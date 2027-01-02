"""Tests for 3-tier execution modes (review / assisted / turbo), honest copy,
strict Evaluation-tab routing without mandatory threshold, and first-try receptor assignment."""
from __future__ import annotations

import json

import httpx
import pytest

from molchat_agent.bridge import MolDesignBridge
from molchat_agent.config import MolChatConfig
from molchat_agent.conversation.memory import MemoryStore
from molchat_agent.conversation.product_actions import (
    BATCH,
    DOSSIER,
    IMPORT_EXTERNAL,
    SAVE,
    Proposal,
    proposal_answer,
    valid_execution_mode,
    will_auto_approve_workflow,
    will_auto_confirm,
)
from molchat_agent.providers import build_registry
from molchat_agent.server.app import create_app
from molchat_agent.server.auth import mint
from molchat_agent.server.settings_store import SettingsStore
from molchat_agent.server.state import ServerState
from molchat_agent.workflows.iteration import IterationSpec, judge
from molchat_agent.workflows.service import WorkflowProposal, workflow_answer
from molchat_agent.workflows.tool import requests_evaluation_tab, requires_workflow_approval

SECRET = b"test-secret-0123456789abcdef0123456789abcdef"


def _events(response: httpx.Response) -> list[dict]:
    out = []
    for block in response.text.split("\n\n"):
        for line in block.splitlines():
            if line.startswith("data: "):
                out.append(json.loads(line[6:]))
    return out


class _StubBackend:
    async def properties(self, smiles: str) -> dict:
        return {"status": "ok", "canonical_smiles": smiles, "properties": {}}


def _state_for(tmp_path, host_handler=None):
    reg = build_registry(MolChatConfig())
    reg.set_active("fake")
    bridge = None
    if host_handler is not None:
        bridge = MolDesignBridge(
            "http://127.0.0.1:8000",
            client=httpx.AsyncClient(transport=httpx.MockTransport(host_handler), base_url="http://127.0.0.1:8000"),
        )
    state = ServerState(
        secret=SECRET,
        registry=reg,
        memory=MemoryStore(tmp_path / "mem.db"),
        backend=_StubBackend(),
        allowed_origins=(),
        settings=SettingsStore(tmp_path / "settings.json"),
        hosted=True,
        bridge=bridge,
    )

    async def _reg_for_turn(_token):
        return reg

    state.registro_de_turno = _reg_for_turn
    token = mint(SECRET, "user-1", {"read", "chat", "plan", "approve", "cancel"}, 3600)
    return state, reg, {"Authorization": f"Bearer {token}", "X-MolDesign-Token": "host-tok"}


def test_execution_mode_helpers_and_honest_proposal_copy():
    assert valid_execution_mode(None) == "review"
    assert valid_execution_mode("assisted") == "assisted"
    assert valid_execution_mode("turbo") == "turbo"
    assert valid_execution_mode("invalid") == "review"

    assert not will_auto_confirm(SAVE, "review")
    assert will_auto_confirm(SAVE, "assisted")
    assert will_auto_confirm(DOSSIER, "assisted")
    assert not will_auto_confirm(IMPORT_EXTERNAL, "assisted")
    assert not will_auto_confirm(BATCH, "assisted")
    assert will_auto_confirm(IMPORT_EXTERNAL, "turbo")
    assert will_auto_confirm(BATCH, "turbo")

    assert not will_auto_approve_workflow("review")
    assert not will_auto_approve_workflow("assisted")
    assert will_auto_approve_workflow("turbo")

    p_import = Proposal("1", "u", "c", IMPORT_EXTERNAL, {}, {"title": "Importar receptor externo (3CCZ)", "lines": []}, 9999)
    p_save = Proposal("2", "u", "c", SAVE, {}, {"title": "Guardar en Moldex", "lines": []}, 9999)

    txt_assisted_import = proposal_answer([p_import], execution_mode="assisted")
    assert "Todavía no se hizo nada" in txt_assisted_import

    txt_assisted_save = proposal_answer([p_save], execution_mode="assisted")
    assert "automáticamente" in txt_assisted_save
    assert "Todavía no se hizo nada" not in txt_assisted_save

    txt_turbo_import = proposal_answer([p_import], execution_mode="turbo")
    assert "En modo Turbo" in txt_turbo_import
    assert "automáticamente" in txt_turbo_import
    assert "Todavía no se hizo nada" not in txt_turbo_import


def test_threshold_free_iteration_spec_and_routing_guards():
    assert requests_evaluation_tab("Necesito que en la pestaña evaluación me hagas un pequeño cribado virtual")
    assert not requests_evaluation_tab("Hazme un cribado virtual contra 8T69 con 4 moléculas")
    assert requires_workflow_approval("Necesito que en la pestaña evaluación me hagas un pequeño cribado virtual")

    spec = IterationSpec.from_dict({
        "case_name": "VMAT2 serie",
        "pdb_id": "8T69",
        "molecules": [{"name": "A", "smiles": "CCO"}, {"name": "B", "smiles": "CCN"}],
    })
    assert spec.threshold_kcal is None
    assert spec.stop == "all"
    assert spec.save is False
    lines = spec.card_lines()
    assert any("sin umbral" in line.lower() for line in lines)

    outcome, _ = judge(spec, -7.2, "passed")
    assert outcome == "qualifies"
    outcome_near, _ = judge(spec, -7.2, "failed")
    assert outcome_near == "near"

    wf = WorkflowProposal("a" * 32, "u", "c", spec, 9999)
    ans_assisted = workflow_answer(wf, execution_mode="assisted", evaluation_tab_hint=True)
    assert "Para un mayor cribado utiliza la pestaña Batch" in ans_assisted
    assert "Todavía no se evaluó nada" in ans_assisted

    ans_turbo = workflow_answer(wf, execution_mode="turbo", evaluation_tab_hint=True)
    assert "En modo Turbo" in ans_turbo
    assert "automáticamente" in ans_turbo
    assert "Todavía no se evaluó nada" not in ans_turbo
    assert "Para un mayor cribado utiliza la pestaña Batch" in ans_turbo


@pytest.mark.asyncio
async def test_evaluation_tab_request_blocks_batch_tool_and_builds_threshold_free_plan(tmp_path, monkeypatch):
    state, reg, headers = _state_for(tmp_path, lambda _req: httpx.Response(200, json=[]))
    seen_tools: list[str] = []

    async def model(messages, tools):
        if messages[-1]["role"] == "user":
            seen_tools.extend(t["function"]["name"] for t in tools)
            return {
                "role": "assistant",
                "content": None,
                "tool_calls": [{
                    "id": "p1",
                    "type": "function",
                    "function": {
                        "name": "propose_iteration",
                        "arguments": json.dumps({
                            "case_name": "Caso VMAT2",
                            "pdb_id": "8T69",
                            "molecules": [{"name": "Adrenalina", "smiles": "CNC[C@H](O)c1ccc(O)c(O)c1"}],
                        }),
                    },
                }],
            }
        return {"role": "assistant", "content": "Listo."}

    monkeypatch.setattr(reg.get("fake"), "chat_with_tools", model, raising=False)
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=create_app(state, allowed_hosts=("testserver",))),
        base_url="http://testserver",
    ) as client:
        res = await client.post(
            "/v1/chat",
            headers=headers,
            json={
                "text": "Necesito que en la pestaña evaluación me hagas un pequeño cribado virtual contra 8T69",
                "execution_mode": "assisted",
            },
        )
    ev = _events(res)
    assert "propose_batch_screening" not in seen_tools
    assert "propose_iteration" in seen_tools
    result = next(e["result"] for e in ev if e["type"] == "result")
    assert len(result["workflow_proposals"]) == 1
    assert "Para un mayor cribado utiliza la pestaña Batch" in result["text"]


@pytest.mark.asyncio
async def test_turbo_mode_honest_external_import_message(tmp_path, monkeypatch):
    def host(req: httpx.Request) -> httpx.Response:
        if req.url.path == "/red/estado":
            return httpx.Response(200, json={"destinos": [{"id": "rcsb-archivos", "autorizado": True}]})
        return httpx.Response(200, json=[])

    state, reg, headers = _state_for(tmp_path, host)
    tool_outputs: list[dict] = []

    async def model(messages, tools):
        if messages[-1]["role"] == "user":
            return {
                "role": "assistant",
                "content": None,
                "tool_calls": [{
                    "id": "imp1",
                    "type": "function",
                    "function": {
                        "name": "propose_external_receptor_import",
                        "arguments": json.dumps({
                            "source": "rcsb",
                            "identifier": "3CCZ",
                            "name": "HMGCR 3CCZ",
                            "chain_id": "A",
                        }),
                    },
                }],
            }
        tool_outputs.append(json.loads(messages[-1]["content"]))
        return {"role": "assistant", "content": "Importación en marcha en modo Turbo."}

    monkeypatch.setattr(reg.get("fake"), "chat_with_tools", model, raising=False)
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=create_app(state, allowed_hosts=("testserver",))),
        base_url="http://testserver",
    ) as client:
        res = await client.post(
            "/v1/chat",
            headers=headers,
            json={"text": "Importa 3CCZ desde RCSB", "execution_mode": "turbo"},
        )
    ev = _events(res)
    assert tool_outputs and tool_outputs[0]["status"] == "auto_confirming"
    result = next(e["result"] for e in ev if e["type"] == "result")
    assert "En modo Turbo" in result["text"]
    assert "Todavía no se hizo nada" not in result["text"]


@pytest.mark.asyncio
async def test_assign_receptor_succeeds_first_try_for_imported_receptor_and_uuid_and_readiness(tmp_path, monkeypatch):
    def host(req: httpx.Request) -> httpx.Response:
        if req.url.path == "/targets/":
            return httpx.Response(200, json=[
                {"id": "6e0e124c-164b-47b1-9bd3-d83d59a74eae", "pdb_id": "USR_FBC2B4", "name": "HMGCR (3CCZ)", "disponible": True, "seccion_catalogo": "propio"},
                {"id": "11111111-1111-1111-1111-111111111111", "pdb_id": "8T69", "name": "VMAT2", "disponible": True, "seccion_catalogo": "verificado"},
            ])
        if req.url.path == "/evaluation/preflight":
            return httpx.Response(200, json={"overall_status": "ok", "checks": []})
        return httpx.Response(200, json={})

    state, reg, headers = _state_for(tmp_path, host)
    conv_id = state.memory.create_conversation("user-1")
    state.memory.add_message(
        conv_id,
        "user-1",
        "assistant",
        "Importar receptor externo: receptor importado en «Tus receptores» como USR_FBC2B4 («HMGCR (3CCZ)», privado y sin calibrar).",
    )

    # Case A: user replies "si, acepto" referencing freshly imported USR_FBC2B4 -> should dispatch immediately!
    captured_dispatches: list[str] = []

    async def model_imported(messages, tools):
        if messages[-1]["role"] == "user":
            return {
                "role": "assistant",
                "content": None,
                "tool_calls": [{
                    "id": "a1",
                    "type": "function",
                    "function": {"name": "assign_case_receptor", "arguments": json.dumps({"case_name": "caso1", "pdb_id": "USR_FBC2B4"})},
                }],
            }
        return {"role": "assistant", "content": "Asignado."}

    monkeypatch.setattr(reg.get("fake"), "chat_with_tools", model_imported, raising=False)
    app = create_app(state, allowed_hosts=("testserver",))
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://testserver") as client:
        # Resolve the pending host future asynchronously when case_receptor is queued
        import asyncio

        async def auto_reply():
            for _ in range(300):
                if state.receptor_requests:
                    rid, (_sub, fut) = next(iter(state.receptor_requests.items()))
                    captured_dispatches.append(rid)
                    if not fut.done():
                        fut.set_result({"status": "applied"})
                    return
                await asyncio.sleep(0.01)

        task = asyncio.create_task(auto_reply())
        res = await client.post("/v1/chat", headers=headers, json={"text": "si, acepto", "conversation_id": conv_id})
        await task
    ev = _events(res)
    case_rec_events = [e for e in ev if e.get("type") == "case_receptor"]
    assert len(case_rec_events) == 1
    assert case_rec_events[0]["pdb_id"] == "USR_FBC2B4"

    # Case B: brand-new conversation, user asks for "el receptor verificado", model checks readiness then assigns 8T69
    async def model_readiness(messages, tools):
        if messages[-1]["role"] == "user":
            return {
                "role": "assistant",
                "content": None,
                "tool_calls": [{
                    "id": "r1",
                    "type": "function",
                    "function": {"name": "check_receptor_readiness", "arguments": json.dumps({"pdb_id": "8T69"})},
                }],
            }
        if messages[-1].get("tool_call_id") == "r1":
            return {
                "role": "assistant",
                "content": None,
                "tool_calls": [{
                    "id": "a2",
                    "type": "function",
                    "function": {"name": "assign_case_receptor", "arguments": json.dumps({"case_name": "caso2", "pdb_id": "8T69"})},
                }],
            }
        return {"role": "assistant", "content": "Asignado 8T69."}

    monkeypatch.setattr(reg.get("fake"), "chat_with_tools", model_readiness, raising=False)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://testserver") as client:
        async def auto_reply2():
            for _ in range(300):
                if state.receptor_requests:
                    _rid, (_sub, fut) = next(iter(state.receptor_requests.items()))
                    if not fut.done():
                        fut.set_result({"status": "applied"})
                    return
                await asyncio.sleep(0.01)

        task2 = asyncio.create_task(auto_reply2())
        res2 = await client.post("/v1/chat", headers=headers, json={"text": "asigna el receptor verificado al caso caso2"})
        await task2
    ev2 = _events(res2)
    case_rec_events2 = [e for e in ev2 if e.get("type") == "case_receptor"]
    assert len(case_rec_events2) == 1
    assert case_rec_events2[0]["pdb_id"] == "8T69"

    # Case C: model passes UUID returned by search_receptors -> normalized to USR_FBC2B4
    async def model_uuid(messages, tools):
        if messages[-1]["role"] == "user":
            return {
                "role": "assistant",
                "content": None,
                "tool_calls": [{
                    "id": "s1",
                    "type": "function",
                    "function": {"name": "search_receptors", "arguments": json.dumps({"query": "3CCZ"})},
                }],
            }
        if messages[-1].get("tool_call_id") == "s1":
            return {
                "role": "assistant",
                "content": None,
                "tool_calls": [{
                    "id": "a3",
                    "type": "function",
                    "function": {
                        "name": "assign_case_receptor",
                        "arguments": json.dumps({"case_name": "caso3", "pdb_id": "6e0e124c-164b-47b1-9bd3-d83d59a74eae"}),
                    },
                }],
            }
        return {"role": "assistant", "content": "Asignado."}

    monkeypatch.setattr(reg.get("fake"), "chat_with_tools", model_uuid, raising=False)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://testserver") as client:
        async def auto_reply3():
            for _ in range(300):
                if state.receptor_requests:
                    _rid, (_sub, fut) = next(iter(state.receptor_requests.items()))
                    if not fut.done():
                        fut.set_result({"status": "applied"})
                    return
                await asyncio.sleep(0.01)

        task3 = asyncio.create_task(auto_reply3())
        res3 = await client.post("/v1/chat", headers=headers, json={"text": "busca 3CCZ y asígnalo a caso3"})
        await task3
    ev3 = _events(res3)
    case_rec_events3 = [e for e in ev3 if e.get("type") == "case_receptor"]
    assert len(case_rec_events3) == 1
    assert case_rec_events3[0]["pdb_id"] == "USR_FBC2B4"


def test_threshold_free_view_outcome_text_and_notebook():
    from molchat_agent.workflows.iteration import IterationOutcome, MoleculeRecord
    from molchat_agent.workflows.notebook import build_notebook, render_markdown
    from molchat_agent.workflows.service import workflow_outcome_text

    spec = IterationSpec.from_dict({
        "case_name": "Serie VMAT2",
        "pdb_id": "8T69",
        "molecules": [{"name": "Ibuprofeno", "smiles": "CC(C)Cc1ccc(C(C)C(=O)O)cc1"}],
    })
    wf = WorkflowProposal("f" * 32, "user-1", None, spec, 9999)
    view = wf.view()
    assert view["has_threshold"] is False

    wf.summary = {
        "state": "completed",
        "selected": {"name": "Ibuprofeno", "vina_kcal_mol": -8.285, "physical_status": "passed", "task_id": "t-1"},
        "saved": None,
        "video": None,
    }
    text = workflow_outcome_text(wf)
    assert "Mejor energía de Vina" in text
    assert "cumplió la regla" not in text

    outcome = IterationOutcome(
        state="completed",
        digest=spec.digest,
        spec=spec.as_dict(),
        records=[
            MoleculeRecord(
                index=1,
                name="Ibuprofeno",
                smiles="CC(C)Cc1ccc(C(C)C(=O)O)cc1",
                status="evaluated",
                outcome="qualifies",
                affinity_kcal=-8.285,
                physical_status="passed",
                task_id="t-1",
            )
        ],
        selected=1,
    )
    nb = build_notebook(outcome, approved_at="2027-01-02T00:00:00Z", finished_at="2027-01-02T00:01:00Z")
    assert nb["molecules"][0]["reading"] == "evaluada (válida)"
    md = render_markdown(nb)
    assert "evaluada (válida)" in md
    assert "cumple la regla" not in md


@pytest.mark.asyncio
async def test_batch_host_prepare_complete_roundtrip_and_unsupported_rollback(tmp_path):
    def host(req: httpx.Request) -> httpx.Response:
        if req.url.path == "/evaluation/batch/run-cohort-42":
            return httpx.Response(404, json={"detail": "not found"})
        if req.url.path == "/evaluation/cohort-runs/run-cohort-42":
            return httpx.Response(
                200,
                json={"id": "run-cohort-42", "cohort_id": "coh-99", "status": "running", "progress": {"total_rows": 2, "eligible_rows": 2, "completed_rows": 1, "failed_rows": 0}},
            )
        return httpx.Response(200, json={})

    state, _reg, headers = _state_for(tmp_path, host)
    conv_id = state.memory.create_conversation("user-1")
    prop = Proposal(
        "b" * 32,
        "user-1",
        conv_id,
        BATCH,
        {"target_pdb_id": "8T69", "molecules": [{"name": "A", "smiles": "CCO"}, {"name": "B", "smiles": "CCN"}]},
        {"title": "Lanzar cribado por lotes (Batch)", "lines": ["Receptor 8T69"]},
        9999999999.0,
    )
    state.proposals[prop.id] = prop
    app = create_app(state, allowed_hosts=("testserver",))

    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://testserver") as client:
        # 1) Prepare host -> locks running & returns spec
        r1 = await client.post(f"/v1/actions/{prop.id}/prepare-host", headers=headers)
        assert r1.status_code == 200
        d1 = r1.json()
        assert d1["state"] == "running"
        assert d1["spec"]["target_pdb_id"] == "8T69"
        assert len(d1["spec"]["molecules"]) == 2

        # 2) Unsupported rolls back to pending cleanly
        r2 = await client.post(f"/v1/actions/{prop.id}/complete-host", headers=headers, json={"status": "unsupported"})
        assert r2.status_code == 200
        assert r2.json()["state"] == "pending"
        assert prop.state == "pending"

        # 3) Prepare again and complete with started cohort run
        r3 = await client.post(f"/v1/actions/{prop.id}/prepare-host", headers=headers)
        assert r3.status_code == 200
        r4 = await client.post(
            f"/v1/actions/{prop.id}/complete-host",
            headers=headers,
            json={"status": "started", "run_id": "run-cohort-42", "cohort_id": "coh-99"},
        )
        assert r4.status_code == 200
        d4 = r4.json()
        assert d4["state"] == "done"
        assert d4["outcome"]["status"] == "started"
        assert d4["outcome"]["batch_id"] == "run-cohort-42"
        assert d4["outcome"]["cohort_id"] == "coh-99"

    # 4) get_batch_status_tool falls back to /evaluation/cohorts/runs/{id} when /evaluation/batch/{id} 404s
    from molchat_agent.conversation.product_actions import get_batch_status_tool

    status = await get_batch_status_tool(state.bridge.with_token("host-tok")).execute({"batch_id": "run-cohort-42"})
    assert status["status"] == "ok"
    assert status["cohort_id"] == "coh-99"
    assert status["batch_status"] == "running"


@pytest.mark.asyncio
async def test_search_receptors_section_propio_orders_newest_first():
    from molchat_agent.conversation.harness_tools import receptor_catalog_tool

    def host(req: httpx.Request) -> httpx.Response:
        if req.url.path == "/targets/":
            return httpx.Response(200, json=[
                {"id": "1", "pdb_id": "8T69", "name": "VMAT2", "is_private": False, "seccion_catalogo": "verificado", "disponible": True, "created_at": "2026-10-01T00:00:00"},
                {"id": "2", "pdb_id": "USR_OLD001", "name": "Antiguo", "is_private": True, "seccion_catalogo": None, "disponible": True, "created_at": "2026-12-01T10:00:00"},
                {"id": "3", "pdb_id": "USR_NEW999", "name": "Reciente 3CCZ", "is_private": True, "seccion_catalogo": None, "disponible": True, "created_at": "2027-01-02T03:45:26"},
            ])
        return httpx.Response(404)

    bridge = MolDesignBridge(
        "http://127.0.0.1:8000",
        client=httpx.AsyncClient(transport=httpx.MockTransport(host), base_url="http://127.0.0.1:8000"),
    ).with_token("tok")
    tool = receptor_catalog_tool(bridge)

    res = await tool.execute({"query": "*", "section": "propio"})
    assert res["status"] == "ok"
    assert res["section"] == "propio"
    assert res["total"] == 2
    assert [r["pdb_id"] for r in res["receptors"]] == ["USR_NEW999", "USR_OLD001"]
    assert res["receptors"][0]["created_at"] == "2027-01-02T03:45:26"

    # Alias "privado" normalizes to "propio".
    res_alias = await tool.execute({"query": "*", "section": "privado"})
    assert res_alias["status"] == "ok"
    assert res_alias["section"] == "propio"
    assert [r["pdb_id"] for r in res_alias["receptors"]] == ["USR_NEW999", "USR_OLD001"]


def test_iteration_summary_surfaces_critical_stereochemistry_warnings():
    from molchat_agent.workflows.iteration import IterationOutcome, MoleculeRecord
    from molchat_agent.workflows.service import summarize, workflow_outcome_text

    spec = IterationSpec.from_dict({
        "case_name": "Fármacos",
        "pdb_id": "USR_FBC2B4",
        "molecules": [
            {"name": "Alprazolam", "smiles": "Cc1nnc2n1-c1ccc(Cl)cc1C(c1ccccc1)=NC2"},
            {"name": "Metilfenidato", "smiles": "COC(=O)C(c1ccccc1)C1CCCCN1"},
            {"name": "Ketamina", "smiles": "CNC1(c2ccccc2Cl)CCCCC1=O"},
        ],
    })
    wf = WorkflowProposal("d" * 32, "user-1", None, spec, 9999)
    outcome = IterationOutcome(
        state="completed",
        digest=spec.digest,
        spec=spec.as_dict(),
        records=[
            MoleculeRecord(index=1, name="Alprazolam", smiles="Cc1nnc2n1-c1ccc(Cl)cc1C(c1ccccc1)=NC2", status="evaluated", outcome="qualifies", affinity_kcal=-7.708, physical_status="passed", task_id="t-1", run={"stereo": {"unassigned_centers": 0, "unassigned_double_bonds": 0}, "warnings": []}),
            MoleculeRecord(index=2, name="Metilfenidato", smiles="COC(=O)C(c1ccccc1)C1CCCCN1", status="evaluated", outcome="qualifies", affinity_kcal=-6.438, physical_status="passed", task_id="t-2", run={"stereo": {"unassigned_centers": 2, "unassigned_double_bonds": 0}, "warnings": [{"severity": "critica", "code": "ESTEREOQUIMICA_NO_DECLARADA", "message": "2 centros sin declarar"}]}),
            MoleculeRecord(index=3, name="Ketamina", smiles="CNC1(c2ccccc2Cl)CCCCC1=O", status="evaluated", outcome="qualifies", affinity_kcal=-6.094, physical_status="passed", task_id="t-3", run={"stereo": {"unassigned_centers": 1, "unassigned_double_bonds": 0}, "warnings": [{"severity": "critica", "code": "ESTEREOQUIMICA_NO_DECLARADA", "message": "1 centro sin declarar"}]}),
        ],
        selected=1,
    )
    wf.outcome = outcome
    wf.summary = summarize(outcome, wf)

    assert len(wf.summary["critical_warnings"]) == 1
    assert "Metilfenidato (2 centros quirales)" in wf.summary["critical_warnings"][0]
    assert "Ketamina (1 centro quiral)" in wf.summary["critical_warnings"][0]
    assert "Alprazolam" not in wf.summary["critical_warnings"][0]
    assert wf.summary["critical_warnings"][0] in wf.summary["notes"]

    msg = workflow_outcome_text(wf)
    assert "Aviso crítico — estereoquímica sin declarar" in msg
    assert "Metilfenidato (2 centros quirales)" in msg
    assert "Ketamina (1 centro quiral)" in msg


