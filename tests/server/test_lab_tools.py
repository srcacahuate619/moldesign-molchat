"""Tests for the 11 new MolChat tools: read-only audit/SAR/PLIF/RDKit tools, human-approved actions, and opt-in red APIs."""
from __future__ import annotations

import base64
import json
from pathlib import Path

import httpx
import pytest

from molchat_agent.bridge import MolDesignBridge
from molchat_agent.config import MolChatConfig
from molchat_agent.conversation.memory import MemoryStore
from molchat_agent.conversation.tools import QualityBackend
from molchat_agent.providers import build_registry
from molchat_agent.server.app import create_app
from molchat_agent.server.auth import mint, standalone_secret
from molchat_agent.server.state import ServerState

FIXTURES = Path(__file__).parent.parent / "quality" / "fixtures" / "properties.json"
NOW = 1_800_000_000
MOLECULE = "3f2b8c1e-5a47-4d0e-9c1b-7e6a2d4f8b10"
TASK = "t-8t69"
BATCH_ID = "batch-8t69-01"
ALL_SCOPES = {"read", "chat", "plan", "approve", "cancel", "transcribe"}


def events(response: httpx.Response) -> list[dict]:
    return [json.loads(line[5:].strip()) for line in response.text.splitlines() if line.startswith("data:")]


def call(name: str, args: dict, call_id: str = "c1") -> dict:
    return {"id": call_id, "type": "function", "function": {"name": name, "arguments": json.dumps(args)}}


class StubLabBackend:
    """In-memory MolDesign stub reproducing the real router response shapes."""

    def __init__(self) -> None:
        self.calls: list[tuple[str, str, dict, object]] = []
        self.consents: dict[str, bool] = {
            "pubchem@pubchem.ncbi.nlm.nih.gov": False,
            "chembl@www.ebi.ac.uk": False,
            "rcsb-datos@data.rcsb.org": False,
        }
        self.offline = False

    def handler(self, request: httpx.Request) -> httpx.Response:
        method = request.method
        path = request.url.path
        params = dict(request.url.params)
        raw_body = request.content
        body: object = None
        if raw_body and request.headers.get("content-type", "").startswith("application/json"):
            try:
                body = json.loads(raw_body.decode("utf-8"))
            except ValueError:
                body = raw_body.decode("utf-8", errors="replace")
        elif raw_body:
            body = f"<multipart:{len(raw_body)}B>"

        self.calls.append((method, path, params, body))

        # ── Network consent (/ai/consent/red) ─────────────────────────
        if path.startswith("/ai/consent/red"):
            hosts = {
                "pubchem": "pubchem.ncbi.nlm.nih.gov",
                "chembl": "www.ebi.ac.uk",
                "rcsb-datos": "data.rcsb.org",
            }
            if method == "POST" and isinstance(body, dict):
                svc = str(body.get("servicio") or "")
                if svc in hosts:
                    self.consents[f"{svc}@{hosts[svc]}"] = True
            elif method == "DELETE":
                svc = path.rsplit("/", 1)[-1]
                if svc in hosts:
                    self.consents[f"{svc}@{hosts[svc]}"] = False
            destinos = [
                {"servicio": svc, "host": host, "consentido": self.consents.get(f"{svc}@{host}", False)}
                for svc, host in hosts.items()
            ]
            return httpx.Response(200, json={"modo_offline": self.offline, "destinos": destinos})

        # ── History & Receipts (#1) ───────────────────────────────────
        if method == "GET" and path == "/history/evaluations":
            return httpx.Response(200, json={
                "items": [{
                    "molecule_id": MOLECULE,
                    "task_id": TASK,
                    "name": "Tetrabenazina",
                    "smiles": "COc1cc2c(cc1OC)C1CC(=O)C(CC(C)C)CN1CC2",
                    "target_pdb_id": "8T69",
                    "target_name": "VMAT2",
                    "affinity_kcal": -8.4,
                    "pose_busters_passed": True,
                    "created_at": "2026-11-26T10:00:00Z",
                    "is_saved": False,
                }],
                "page": 1,
                "page_size": 15,
                "total": 1,
                "has_next": False,
            })
        if method == "GET" and path == "/molcy/fuentes":
            return httpx.Response(200, json={
                "moldex": [{"id": MOLECULE, "task_id": TASK}],
            })
        if method == "GET" and path == f"/evaluation/status/{TASK}":
            return httpx.Response(200, json={
                "task_id": TASK,
                "status": "SUCCESS",
                "result": {
                    "molecule_id": MOLECULE,
                    "target_name": "VMAT2",
                    "target_pdb_id": "8T69",
                    "affinity_kcal": -8.4,
                    "vina_version": "1.2.7",
                    "vina_random_seed": 42,
                    "target_calibracion": {"estado": "verificado", "intento": "CAL-D-01-R4-2-VMAT2-8T69"},
                    "receptor_sha256": "8fc027ca" + "0" * 56,
                },
            })
        if method == "GET" and path == f"/history/receipts/{TASK}":
            pdf_bytes = b"%PDF-1.4\n%MolDesign receipt\n"
            return httpx.Response(200, json={
                "filename": f"recibo_{TASK}.pdf",
                "pdf_base64": base64.b64encode(pdf_bytes).decode("ascii"),
            })

        # ── Interactions PLIF (#2) ────────────────────────────────────
        if method == "GET" and path == f"/evaluation/interactions/{MOLECULE}":
            return httpx.Response(200, json={
                "molecule_id": MOLECULE,
                "task_id": TASK,
                "pose_rank": int(params.get("pose_rank", 1)),
                "total_interactions": 2,
                "summary": {"hbond": 1, "pi_stacking": 1},
                "contact_coverage": "first_match_per_type_and_residue",
                "receptor_chemistry": "standard_residue_templates",
                "pose_identity_verification": "stored_run_path_and_current_file_hash",
                "hydrogen_model": "rdkit_addhs",
                "interactions": [
                    {
                        "type": "hbond",
                        "residue": "GLU312A",
                        "residue_name": "GLU",
                        "distance": 2.91,
                        "angle": 141.5,
                        "ligand_atom": "N12",
                        "protein_atom": "OE1",
                    },
                    {
                        "type": "pi_stacking",
                        "residue": "PHE334A",
                        "residue_name": "PHE",
                        "distance": 4.28,
                        "ligand_atom": "C5",
                        "protein_atom": "CG",
                    },
                ],
            })

        # ── Targets & Preflight (#3) ──────────────────────────────────
        if method == "GET" and path == "/targets/":
            return httpx.Response(200, json=[{
                "pdb_id": "8T69",
                "name": "Human VMAT2 bound to tetrabenazine",
                "organism": "Homo sapiens",
                "chain": "A",
                "resolution": 3.1,
                "structural_family": "MFS transporter",
                "is_private": False,
                "disponible": True,
                "seccion_catalogo": "verificado",
                "calibracion": {"estado": "verificado", "rho": 0.39},
                "avisos_catalogo": [],
                "site_chains": ["A"],
                "site_ligand": "TBZ",
                "is_prepared": True,
            }])
        if method == "POST" and path == "/evaluation/preflight":
            return httpx.Response(200, json={
                "schema_version": "1",
                "receptor": {
                    "pdb_id": "8T69",
                    "calibracion": {"estado": "verificado", "rho": 0.39, "ic_95": [0.22, 0.54]},
                    "site_ligand_removed": "TBZ",
                },
                "controls": [
                    {
                        "code": "LIGANDO_VALIDEZ",
                        "state": "pasa",
                        "title": "Validez del SMILES",
                        "observation": "SMILES válido.",
                        "reason": "OK",
                        "provenance": "chem.validator",
                    },
                    {
                        "code": "RECEPTOR_METALES",
                        "state": "advertencia",
                        "title": "Metales retirados",
                        "observation": "Sin metales coordinados cerca del sitio.",
                        "reason": "Revisión informativa.",
                        "provenance": "preparer",
                    },
                ],
                "technical_blockers": [],
                "warnings": ["RECEPTOR_METALES"],
                "not_evaluated": [],
            })

        # ── SAR & Cohorts (#4) ────────────────────────────────────────
        if method == "GET" and path == f"/sar/{MOLECULE}":
            return httpx.Response(200, json={
                "target_pdb_id": "8T69",
                "target_name": "VMAT2",
                "base_affinity": -8.4,
                "total_analogs": 2,
                "results": [
                    {
                        "molecule_id": MOLECULE,
                        "task_id": TASK,
                        "name": "Tetrabenazina",
                        "smiles": "COc1cc2c(cc1OC)C1CC(=O)C(CC(C)C)CN1CC2",
                        "is_base": True,
                        "similarity": 1.0,
                        "affinity_kcal": -8.4,
                        "comparison_state": "base",
                    },
                    {
                        "molecule_id": "44444444-5555-4666-8777-888888888888",
                        "task_id": "t-analog-1",
                        "name": "Analogo-F",
                        "smiles": "COc1cc2c(cc1OC)C1CC(=O)C(CC(C)CF)CN1CC2",
                        "is_base": False,
                        "similarity": 0.86,
                        "affinity_kcal": -8.9,
                        "delta_affinity": -0.5,
                        "comparison_state": "comparable",
                        "structural_change": "F terminal en isobutilo",
                    },
                ],
            })
        if method == "GET" and path == "/evaluation/cohorts":
            return httpx.Response(200, json=[
                {"id": "coh-1", "name": "Serie VMAT2 R4", "target_pdb_id": "8T69", "size": 89},
            ])

        # ── Anti-targets & Selectivity (#6) ───────────────────────────
        if method == "GET" and path == "/pro/anti-targets":
            return httpx.Response(200, json={
                "anti_targets": [
                    {"id": "hERG", "pdb_id": "5VA1", "name": "hERG potassium channel", "por_defecto": True, "source": "default"},
                    {"id": "CYP3A4", "pdb_id": "1TQN", "name": "Cytochrome P450 3A4", "disponible": True, "source": "bowes2012"},
                ],
            })
        if method == "POST" and path == f"/pro/selectivity/{MOLECULE}":
            return httpx.Response(200, json={
                "molecule_id": MOLECULE,
                "selectivity_verdict": "SELECTIVE",
                "selectivity_delta_delta_g": 2.6,
                "peor_anti_diana": "1TQN",
                "anti_dianas_evaluadas": 2,
                "anti_dianas_solicitadas": 2,
            })

        # ── Batch Screening (#7) ──────────────────────────────────────
        if method == "POST" and path == "/evaluation/batch":
            return httpx.Response(200, json={
                "batch_id": BATCH_ID,
                "status": "QUEUED",
                "total_molecules": 2,
                "target_pdb_id": params.get("target_pdb_id", "8T69"),
            })
        if method == "GET" and path == f"/evaluation/batch/{BATCH_ID}":
            return httpx.Response(200, json={
                "batch_id": BATCH_ID,
                "status": "COMPLETED",
                "total": 2,
                "completed": 2,
                "failed": 0,
                "progress": 100,
                "results": [
                    {"name": "cand-1", "affinity_kcal": -8.7, "status": "SUCCESS"},
                    {"name": "cand-2", "affinity_kcal": -7.9, "status": "SUCCESS"},
                ],
            })

        # ── Dossier Preview/Package (#8) ──────────────────────────────
        if method == "POST" and path == f"/evaluation/dossier/{MOLECULE}/preview":
            return httpx.Response(
                200,
                content=b"%PDF-1.4\n%MolDesign Dossier\n",
                headers={
                    "content-type": "application/pdf",
                    "content-disposition": 'attachment; filename="dossier_8t69.pdf"',
                },
            )
        if method == "POST" and path == f"/evaluation/dossier/{MOLECULE}/package":
            return httpx.Response(
                200,
                content=b"PK\x03\x04reproducible-package",
                headers={
                    "content-type": "application/zip",
                    "content-disposition": 'attachment; filename="paquete_8t69.zip"',
                },
            )

        # ── Runtime Resources (#11) ───────────────────────────────────
        if method == "GET" and path == "/evaluation/engines":
            return httpx.Response(200, json={
                "docking": [
                    {"id": "vina", "nombre": "AutoDock Vina", "disponible": True, "estado": "listo", "version": "1.2.7"},
                    {"id": "qvina2", "nombre": "QuickVina 2", "disponible": False, "estado": "no_disponible", "motivo": "No empaquetado"},
                ],
                "peptido": [
                    {"id": "esmfold", "nombre": "ESMFold", "disponible": False, "estado": "descargable", "motivo": "Modelo 8.4 GB sin descargar"},
                ],
            })
        if method == "GET" and path == "/hardware":
            return httpx.Response(200, json={"cpu_cores": 16, "ram_gb": 32.0, "gpu_available": True, "gpu_name": "RTX 4070"})
        if method == "GET" and path == "/rescoring/ram":
            return httpx.Response(200, json={"process_ram_mb": 412.5})
        if method == "GET" and path == "/molcy/renderizador":
            return httpx.Response(200, json={"available": True, "blender_version": "4.2.0", "gpu": True})

        return httpx.Response(404, json={"detail": f"Unmocked route: {method} {path}"})


class StubExternalNet:
    """Stub HTTP client for ChEMBL (#9) and RCSB PDB (#10) zero-leakage tests."""

    def __init__(self) -> None:
        self.requested_urls: list[str] = []

    def handler(self, request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        self.requested_urls.append(url)
        if "ebi.ac.uk/chembl/api/data/molecule" in url:
            return httpx.Response(200, json={
                "molecules": [{
                    "molecule_chembl_id": "CHEMBL1201733",
                    "pref_name": "TETRABENAZINE",
                    "max_phase": "4.0",
                    "molecule_type": "Small molecule",
                    "molecule_structures": {"canonical_smiles": "COc1cc2c(cc1OC)C1CC(=O)C(CC(C)C)CN1CC2"},
                    "molecule_properties": {"full_mwt": "317.43", "alogp": "3.12"},
                }],
            })
        if "ebi.ac.uk/chembl/api/data/activity.json" in url:
            return httpx.Response(200, json={
                "activities": [{
                    "target_pref_name": "Vesicular monoamine transporter 2",
                    "target_organism": "Homo sapiens",
                    "standard_type": "Ki",
                    "standard_relation": "=",
                    "standard_value": "4.2",
                    "standard_units": "nM",
                    "pchembl_value": "8.38",
                    "assay_type": "B",
                    "assay_chembl_id": "CHEMBL853189",
                    "document_chembl_id": "CHEMBL1139543",
                }],
            })
        if "data.rcsb.org/rest/v1/core/entry/8T69" in url:
            return httpx.Response(200, json={
                "struct": {"title": "Cryo-EM structure of human VMAT2 in complex with tetrabenazine"},
                "exptl": [{"method": "ELECTRON MICROSCOPY"}],
                "rcsb_entry_info": {
                    "resolution_combined": [3.10],
                    "deposited_polymer_monomer_count": 514,
                    "deposited_nonpolymer_entity_instance_count": 2,
                },
                "rcsb_accession_info": {"initial_release_date": "2023-11-15T00:00:00Z"},
                "rcsb_entry_container_identifiers": {"polymer_entity_ids": ["1"], "non_polymer_entity_ids": ["2"]},
            })
        if "data.rcsb.org/rest/v1/core/polymer_entity/8T69/1" in url:
            return httpx.Response(200, json={
                "rcsb_polymer_entity": {"pdbx_description": "Synaptic vesicular amine transporter"},
                "rcsb_entity_source_organism": [{"ncbi_scientific_name": "Homo sapiens"}],
                "rcsb_polymer_entity_container_identifiers": {"uniprot_ids": ["Q05940"], "auth_asym_ids": ["A"]},
            })
        if "data.rcsb.org/rest/v1/core/nonpolymer_entity/8T69/2" in url:
            return httpx.Response(200, json={"pdbx_entity_nonpoly": {"comp_id": "TBZ", "name": "Tetrabenazine"}})
        return httpx.Response(404, json={"detail": f"Unmocked external URL: {url}"})


class LabChatHarness:
    """Boots hostedMolChat sidecar over StubLabBackend + StubExternalNet with a scripted Fake model."""

    def __init__(self, tmp_path: Path, monkeypatch) -> None:
        self.backend = StubLabBackend()
        self.ext = StubExternalNet()
        self.secret = standalone_secret()
        monkeypatch.setattr("molchat_agent.server.auth.time.time", lambda: NOW)
        registry = build_registry(MolChatConfig())
        registry.set_active("fake")
        self.registry = registry
        self.state = ServerState(
            secret=self.secret,
            registry=registry,
            memory=MemoryStore(tmp_path / "mem.db"),
            backend=QualityBackend(FIXTURES),
            hosted=True,
        )
        self.headers = {"Authorization": f"Bearer {mint(self.secret, 'owner', ALL_SCOPES, 3600, now=NOW)}"}
        self.script: list[dict] = []
        self.final = "Listo."
        self.seen_tools: set[str] = set()
        self.tool_results: list[dict] = []

        async def model(messages, tools):
            if messages[-1]["role"] == "user":
                self.seen_tools = {item["function"]["name"] for item in tools}
                if self.script:
                    return {"role": "assistant", "content": None, "tool_calls": list(self.script)}
            elif messages[-1]["role"] == "tool":
                tail = []
                for msg in reversed(messages):
                    if msg["role"] != "tool":
                        break
                    tail.append(json.loads(msg["content"]))
                self.tool_results = list(reversed(tail))
            return {"role": "assistant", "content": self.final}

        monkeypatch.setattr(registry.get("fake"), "chat_with_tools", model, raising=False)

        async def registry_for_turn(_token):
            return registry

        monkeypatch.setattr(self.state, "registro_de_turno", registry_for_turn)

    async def __aenter__(self) -> LabChatHarness:
        self.host_http = httpx.AsyncClient(
            base_url="http://127.0.0.1:8000",
            transport=httpx.MockTransport(self.backend.handler),
        )
        self.ext_http = httpx.AsyncClient(
            transport=httpx.MockTransport(self.ext.handler),
        )
        self.state.bridge = MolDesignBridge(client=self.host_http, token="test-host-token")
        self.state.pubchem_client = self.ext_http
        app = create_app(self.state, allowed_hosts=("testserver",))
        self.client = httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://testserver")
        return self

    async def __aexit__(self, *_exc) -> None:
        await self.client.aclose()
        await self.host_http.aclose()
        await self.ext_http.aclose()

    async def say(self, text: str, script: list[dict] | tuple[dict, ...] = (), final: str = "Listo.") -> dict:
        self.script = list(script)
        self.final = final
        self.tool_results = []
        resp = await self.client.post(
            "/v1/chat",
            headers=self.headers,
            json={"text": text, **({"conversation_id": self.conv} if getattr(self, "conv", None) else {})},
        )
        assert resp.status_code == 200
        evs = events(resp)
        self.conv = next(e["id"] for e in evs if e["type"] == "conversation")
        return next(e["result"] for e in evs if e["type"] == "result")


@pytest.mark.asyncio
async def test_all_new_read_only_tools_and_numeric_verification(tmp_path, monkeypatch):
    async with LabChatHarness(tmp_path, monkeypatch) as h:
        # 1. History & receipt (#1)
        res = await h.say(
            "Lista mis evaluaciones y el recibo de t-8t69",
            script=[
                call("list_evaluations", {"target_pdb_id": "8T69"}, "c1"),
                call("get_run_receipt", {"task_id": TASK}, "c2"),
            ],
            final="Tetrabenazina obtuvo -8.4 kcal/mol en 8T69 con recibo disponible.",
        )
        assert "list_cases" in h.seen_tools
        assert len(h.tool_results) == 2
        assert h.tool_results[0]["evaluations"][0]["in_moldex"] is True
        assert h.tool_results[1]["receipt_available"] is True
        assert h.tool_results[1]["vina_version"] == "1.2.7"
        assert "[dato no verificado]" not in res["text"]

        # 2. PLIF Interactions (#2)
        res = await h.say(
            "Contactos de t-8t69",
            script=[call("inspect_interactions", {"task_id": TASK, "pose_rank": 1})],
            final="Detecté puente de hidrógeno con GLU312A a 2.91 Å y pi-stacking con PHE334A a 4.28 Å.",
        )
        assert h.tool_results[0]["total_interactions"] == 2
        assert "[dato no verificado]" not in res["text"]

        # 3. Receptor readiness / preflight (#3)
        res = await h.say(
            "Revisa si 8T69 está listo",
            script=[call("check_receptor_readiness", {"pdb_id": "8T69", "smiles": "CCO"})],
            final="8T69 está en sección verificado con rho 0.39, 0 bloqueos y 1 advertencia.",
        )
        pref = h.tool_results[0]["preflight"]
        assert pref["overall_status"] == "advertencia"
        assert pref["blocking_count"] == 0
        assert pref["warning_count"] == 1
        assert pref["calibracion"]["estado"] == "verificado"
        assert "[dato no verificado]" not in res["text"]

        # 4. SAR series + cohorts (#4)
        res = await h.say(
            "Tabla SAR y cohortes",
            script=[
                call("inspect_sar", {"molecule_id": MOLECULE}, "s1"),
                call("inspect_sar", {}, "s2"),
            ],
            final="Analogo-F tiene Tanimoto 0.86 y delta -0.5 kcal/mol; hay 1 cohorte de 89 compuestos.",
        )
        assert h.tool_results[0]["comparable_analogs"] == 1
        assert h.tool_results[1]["total_cohorts"] == 1
        assert "[dato no verificado]" not in res["text"]

        # 5. Local RDKit analog validator (#5)
        res = await h.say(
            "Valida un análogo fluorado y una rodanina PAINS",
            script=[
                call("validate_analog_candidates", {
                    "parent_smiles": "c1ccccc1C(=O)O",
                    "candidates": [
                        {"name": "p-fluoro", "smiles": "Fc1ccc(C(=O)O)cc1"},
                        {"name": "rodanina", "smiles": "O=C1NC(=S)SC1=Cc1ccccc1"},
                        {"name": "roto", "smiles": "C1(invalid"},
                    ],
                }),
            ],
            final="p-fluoro pasó sin alertas; rodanina disparó alerta PAINS y el tercero tiene SMILES inválido.",
        )
        val = h.tool_results[0]
        assert val["status"] == "ok"
        assert val["summary"]["valid"] == 2
        assert val["summary"]["invalid"] == 1
        assert val["candidates"][0]["tanimoto_vs_parent"] > 0
        assert val["candidates"][1]["pains_alerts"], "Rhodanine must trigger RDKit PAINS catalog"

        # 6. Runtime resources (#11)
        res = await h.say(
            "Qué motores y GPU tengo",
            script=[call("check_runtime_resources", {})],
            final="Vina 1.2.7 disponible; GPU RTX 4070 con 32.0 GB RAM y 412.5 MB usados por backend.",
        )
        rt = h.tool_results[0]
        assert rt["engines"]["docking"][0]["version"] == "1.2.7"
        assert rt["backend_ram_mb"] == 412.5
        assert "[dato no verificado]" not in res["text"]


@pytest.mark.asyncio
async def test_human_approved_actions_and_dossier_download(tmp_path, monkeypatch):
    async with LabChatHarness(tmp_path, monkeypatch) as h:
        # Check anti-targets discovery + selectivity proposal
        res = await h.say(
            "Evaluar selectividad contra hERG y CYP3A4",
            script=[
                call("list_anti_targets", {}, "a1"),
                call("propose_selectivity_panel", {"task_id": TASK, "anti_targets": ["hERG", "CYP3A4"]}, "a2"),
            ],
            final="Propuesta lista.",
        )
        assert len(res["action_proposals"]) == 1
        sel_prop = res["action_proposals"][0]
        assert sel_prop["kind"] == "selectivity_panel"
        assert not any(c[0] == "POST" and "/pro/selectivity" in c[1] for c in h.backend.calls)

        conf = await h.client.post(f"/v1/actions/{sel_prop['id']}/confirm", headers=h.headers)
        assert conf.status_code == 200
        assert conf.json()["outcome"]["status"] == "completed"
        assert conf.json()["outcome"]["selectivity_verdict"] == "SELECTIVE"
        assert conf.json()["outcome"]["delta_delta_g"] == 2.6

        # Batch screening proposal & confirmation + status poll
        res = await h.say(
            "Corre un lote en 8T69",
            script=[
                call("propose_batch_screening", {
                    "target_pdb_id": "8T69",
                    "molecules": [
                        {"name": "cand-1", "smiles": "CCO"},
                        {"name": "cand-2", "smiles": "CCN"},
                    ],
                }),
            ],
            final="Propuesta de lote lista.",
        )
        batch_prop = res["action_proposals"][0]
        assert batch_prop["kind"] == "batch_screening"
        assert not any(c[0] == "POST" and c[1] == "/evaluation/batch" for c in h.backend.calls)

        conf_b = await h.client.post(f"/v1/actions/{batch_prop['id']}/confirm", headers=h.headers)
        assert conf_b.status_code == 200
        assert conf_b.json()["outcome"]["batch_id"] == BATCH_ID

        await h.say(
            "Estado del lote",
            script=[call("get_batch_status", {"batch_id": BATCH_ID})],
            final="El lote completó 2 de 2 moléculas (-8.7 y -7.9 kcal/mol).",
        )
        assert h.tool_results[0]["completed"] == 2

        # Dossier PDF proposal -> confirm -> download binary via /v1/actions/{id}/file
        res = await h.say(
            "Exporta el dossier PDF",
            script=[call("propose_dossier_export", {"task_id": TASK, "format": "pdf", "case_name": "Caso VMAT2"})],
            final="Propuesta de dossier lista.",
        )
        dos_prop = res["action_proposals"][0]
        assert dos_prop["kind"] == "export_dossier"
        conf_d = await h.client.post(f"/v1/actions/{dos_prop['id']}/confirm", headers=h.headers)
        assert conf_d.status_code == 200
        outcome_d = conf_d.json()["outcome"]
        assert outcome_d["download_available"] is True
        assert outcome_d["filename"] == "dossier_8t69.pdf"

        dl = await h.client.get(f"/v1/actions/{dos_prop['id']}/file", headers=h.headers)
        assert dl.status_code == 200
        assert dl.content.startswith(b"%PDF-1.4")


@pytest.mark.asyncio
async def test_opt_in_external_apis_zero_leakage_and_consent_routes(tmp_path, monkeypatch):
    async with LabChatHarness(tmp_path, monkeypatch) as h:
        # Must make ZERO external HTTP calls before user authorizes consent
        await h.say(
            "Busca tetrabenazina en ChEMBL y 8T69 en RCSB",
            script=[
                call("chembl_lookup", {"query": "tetrabenazine"}, "e1"),
                call("pdb_lookup", {"pdb_id": "8T69"}, "e2"),
            ],
            final="Sin permiso en Ajustes.",
        )
        assert h.ext.requested_urls == []
        assert h.tool_results[0]["status"] == "permission_denied"
        assert h.tool_results[1]["status"] == "permission_denied"

        # Sidecar consent routes grant ChEMBL & RCSB-datos cleanly
        g1 = await h.client.post("/v1/network/permissions/chembl", headers=h.headers)
        g2 = await h.client.post("/v1/network/permissions/rcsb-datos", headers=h.headers)
        assert g1.status_code == 200 and g1.json()["authorized"] is True
        assert g2.status_code == 200 and g2.json()["authorized"] is True

        res = await h.say(
            "Ahora sí busca tetrabenazina en ChEMBL y 8T69 en RCSB",
            script=[
                call("chembl_lookup", {"query": "tetrabenazine"}, "e3"),
                call("pdb_lookup", {"pdb_id": "8T69"}, "e4"),
            ],
            final="ChEMBL reporta Ki = 4.2 nM y RCSB reporta 3.1 Å.",
        )
        assert len(h.ext.requested_urls) >= 3
        assert h.tool_results[0]["status"] == "ok"
        assert h.tool_results[0]["chembl_id"] == "CHEMBL1201733"
        assert h.tool_results[0]["activities"][0]["value"] == 4.2
        assert h.tool_results[1]["status"] == "ok"
        assert h.tool_results[1]["resolution_A"] == 3.1
        assert "[dato no verificado]" not in res["text"]


@pytest.mark.asyncio
async def test_cases_sse_bridge_round_trip(tmp_path, monkeypatch):
    async with LabChatHarness(tmp_path, monkeypatch) as h:
        import asyncio

        h.script = [call("list_cases", {})]
        h.final = "Tienes 1 caso abierto: VMAT2."

        async def push_cases() -> None:
            # Wait briefly until the sidecar registers the pending cases_request
            for _ in range(40):
                if h.state.cases_requests:
                    req_id = next(iter(h.state.cases_requests))
                    resp = await h.client.post(
                        f"/v1/cases-requests/{req_id}/result",
                        headers=h.headers,
                        json={"status": "ok", "cases": [{"id": "c-1", "name": "VMAT2"}]},
                    )
                    assert resp.status_code == 200
                    return
                await asyncio.sleep(0.02)
            raise AssertionError("list_cases did not register a host request")

        chat_task = asyncio.create_task(
            h.client.post("/v1/chat", headers=h.headers, json={"text": "Qué casos tengo abiertos?"})
        )
        await push_cases()
        resp = await chat_task
        assert resp.status_code == 200
        evs = events(resp)
        assert any(e["type"] == "cases_list" for e in evs)
        res = next(e["result"] for e in evs if e["type"] == "result")
        assert "VMAT2" in res["text"]


@pytest.mark.asyncio
async def test_hyphenless_uuid_and_sha256_ic95_identifier_preservation(tmp_path, monkeypatch):
    async with LabChatHarness(tmp_path, monkeypatch) as h:
        unhyphenated = MOLECULE.replace("-", "")
        res = await h.say(
            "Revisa SAR y preflight de 8T69",
            script=[
                call("inspect_sar", {"molecule_id": unhyphenated}, "u1"),
                call("get_run_receipt", {"task_id": TASK}, "u2"),
                call("check_receptor_readiness", {"pdb_id": "8T69"}, "u3"),
                call("suggest_next_actions", {"actions": [{"kind": "general", "text": "Ver interacciones"}]}, "u4"),
            ],
            final=(
                "Tabla SAR lista con 1 comparable (delta -0.5 kcal/mol). "
                "Vina 1.2.7 semilla 42; sha256 receptor_sha256 8fc027ca…0000, IC 95 %, fragmento 3f2b8c1e…8b10."
            ),
        )
        assert h.tool_results[0]["status"] == "ok"
        assert h.tool_results[3]["status"] == "ok"
        assert "IMPORTANTE" in h.tool_results[3]["message"]
        assert "[dato no verificado]" not in res["text"]
        assert len(res["suggested_actions"]) == 1

        # Space-grouped thousands (e.g. "36 400", "10 000") and IC50/EC50 identifiers on denied must not false-redact
        res_denied = await h.say(
            "Busca tetrabenazina en ChEMBL",
            script=[call("chembl_lookup", {"query": "tetrabenazine"}, "d1")],
            final="ChEMBL desautorizado; sin valores IC50 o EC50 disponibles.",
        )
        assert "[dato no verificado]" not in res_denied["text"]


@pytest.mark.asyncio
async def test_live_activity_sse_events_and_result_steps(tmp_path, monkeypatch):
    async with LabChatHarness(tmp_path, monkeypatch) as h:
        h.script = [call("check_receptor_readiness", {"pdb_id": "8T69"}, "act-1")]
        h.final = "8T69 está verificado y listo."
        resp = await h.client.post("/v1/chat", headers=h.headers, json={"text": "Audita 8T69"})
        assert resp.status_code == 200
        evs = events(resp)
        activity_phases = [e.get("phase") for e in evs if e.get("type") == "activity"]
        assert "thinking" in activity_phases
        assert "tool_start" in activity_phases
        assert "tool_args" in activity_phases
        assert "tool_end" in activity_phases
        assert "verifying" in activity_phases

        tool_args_ev = next(e for e in evs if e.get("type") == "activity" and e.get("phase") == "tool_args")
        assert "8T69" in tool_args_ev["detail"]

        res = next(e["result"] for e in evs if e.get("type") == "result")
        assert len(res["steps"]) == 1
        assert res["steps"][0]["tool"] == "check_receptor_readiness"
        assert res["steps"][0]["status"] == "ok"
        assert isinstance(res["steps"][0].get("duration_ms"), int)

        # Persisted steps & latency_ms survive reloading the conversation
        conv_id = next(e["id"] for e in evs if e.get("type") == "conversation")
        conv_resp = await h.client.get(f"/v1/conversations/{conv_id}", headers=h.headers)
        assert conv_resp.status_code == 200
        assistant_msg = conv_resp.json()["messages"][-1]
        assert assistant_msg["role"] == "assistant"
        assert len(assistant_msg["steps"]) == 1
        assert assistant_msg["steps"][0]["tool"] == "check_receptor_readiness"
        assert isinstance(assistant_msg.get("latency_ms"), int)


@pytest.mark.asyncio
async def test_turn_notebook_markdown_and_pdf_export_and_auth(tmp_path, monkeypatch):
    async with LabChatHarness(tmp_path, monkeypatch) as h:
        res = await h.say(
            "Audita 8T69 y lista evaluaciones",
            script=[
                call("check_receptor_readiness", {"pdb_id": "8T69"}, "nb-1"),
                call("list_evaluations", {"target_pdb_id": "8T69"}, "nb-2"),
            ],
            final=(
                "1) Auditoría y evaluaciones\n\n"
                "8T69 está verificado con rho 0.39 y **Tetrabenazina** obtuvo `-8.4 kcal/mol`.\n\n"
                "| Receptor | Molécula | Vina |\n"
                "|---|---|---|\n"
                "| 8T69 | Tetrabenazina | -8.4 |\n"
            ),
        )
        nb = res.get("notebook")
        assert isinstance(nb, dict) and isinstance(nb.get("id"), str)
        assert "cuaderno.md" in nb["files"]
        # Successful read tools must also populate evidence blocks (not only on error)
        ev_tools = {ev["tool"] for ev in res.get("evidence", [])}
        assert {"check_receptor_readiness", "list_evaluations"}.issubset(ev_tools)

        md_resp = await h.client.get(f"/v1/notebooks/{nb['id']}/files/cuaderno.md", headers=h.headers)
        assert md_resp.status_code == 200
        assert md_resp.headers.get("cache-control") == "no-store"
        md_text = md_resp.text
        assert "Cuaderno de análisis — MolChat" in md_text
        assert "Audita 8T69 y lista evaluaciones" in md_text
        assert "check_receptor_readiness" in md_text
        assert "8T69 está verificado" in md_text

        if "cuaderno.pdf" in nb["files"]:
            pdf_resp = await h.client.get(f"/v1/notebooks/{nb['id']}/files/cuaderno.pdf", headers=h.headers)
            assert pdf_resp.status_code == 200
            assert pdf_resp.headers.get("content-type", "").startswith("application/pdf")
            assert pdf_resp.content.startswith(b"%PDF-")

        # Unknown file or unknown notebook -> 404
        missing = await h.client.get(f"/v1/notebooks/{nb['id']}/files/other.txt", headers=h.headers)
        assert missing.status_code == 404
        missing_nb = await h.client.get("/v1/notebooks/nonexistent/files/cuaderno.md", headers=h.headers)
        assert missing_nb.status_code == 404

        # Unauthenticated -> 401
        unauth = await h.client.get(f"/v1/notebooks/{nb['id']}/files/cuaderno.md")
        assert unauth.status_code == 401

        # Persisted on-demand notebook & auto-derived conversation summary survive conversation reload
        list_resp = await h.client.get("/v1/conversations", headers=h.headers)
        assert list_resp.status_code == 200
        listed = next(c for c in list_resp.json() if c["id"] == h.conv)
        assert listed["summary"] == "Audita 8T69 y lista evaluaciones"

        conv_resp = await h.client.get(f"/v1/conversations/{h.conv}", headers=h.headers)
        assert conv_resp.status_code == 200
        assistant_msg = conv_resp.json()["messages"][-1]
        conv_nb = assistant_msg.get("notebook")
        assert isinstance(conv_nb, dict) and conv_nb["id"] == f"conv:{h.conv}:1"

        persisted_md = await h.client.get(f"/v1/notebooks/{conv_nb['id']}/files/cuaderno.md", headers=h.headers)
        assert persisted_md.status_code == 200
        assert "Audita 8T69 y lista evaluaciones" in persisted_md.text
        assert "check_receptor_readiness" in persisted_md.text

        if "cuaderno.pdf" in conv_nb["files"]:
            persisted_pdf = await h.client.get(f"/v1/notebooks/{conv_nb['id']}/files/cuaderno.pdf", headers=h.headers)
            assert persisted_pdf.status_code == 200
            assert persisted_pdf.content.startswith(b"%PDF-")

        bad_idx = await h.client.get(f"/v1/notebooks/conv:{h.conv}:99/files/cuaderno.md", headers=h.headers)
        assert bad_idx.status_code == 404
        unauth_conv = await h.client.get(f"/v1/notebooks/{conv_nb['id']}/files/cuaderno.md")
        assert unauth_conv.status_code == 401


@pytest.mark.asyncio
async def test_false_redaction_regression_guards(tmp_path, monkeypatch):
    """Ensure IC95, Ertl 2000, IUPAC locants, receptor calibration, anti-target counts, and UUID tails survive."""
    async with LabChatHarness(tmp_path, monkeypatch) as h:
        res_anti = await h.say(
            "Lista anti-targets",
            script=[call("list_anti_targets", {}, "at-1")],
            final="Devolvió 2 seleccionables (1 default y 1 bowes2012; total 2) con IC50/EC50 de referencia.",
        )
        assert "[dato no verificado]" not in res_anti["text"]

        res_ready = await h.say(
            "Audita 8T69",
            script=[call("check_receptor_readiness", {"pdb_id": "8T69", "smiles": "CCO"}, "cr-1")],
            final="Controles que pasan (1): IC 95 % [0.216; 0.5404], ρ = 0.3918.",
        )
        assert "[dato no verificado]" not in res_ready["text"]

        res_plif = await h.say(
            "PLIF pose 1",
            script=[call("inspect_interactions", {"task_id": TASK, "pose_rank": 1}, "plif-1")],
            final=f"Molécula `{MOLECULE[:8]}…{MOLECULE[-5:]}` con distancia 2.91 Å y índices 1,2.",
        )
        assert "[dato no verificado]" not in res_plif["text"]

        res_analog = await h.say(
            "Valida fluorado vs aspirina",
            script=[call("validate_analog_candidates", {
                "parent_smiles": "CC(=O)Oc1ccccc1C(=O)O",
                "candidates": [{"name": "fluorado", "smiles": "CC(=O)Oc1ccc(F)cc1C(=O)O"}],
            }, "va-1")],
            final="Caída de TPSA en 0.0 unidades y MW +17.99.",
        )
        assert "[dato no verificado]" not in res_analog["text"]

        # Two compute_properties calls allow exact property delta (26.3) and reject wrong arithmetic (+11.50)
        res_delta_ok = await h.say(
            "Compara propiedades de aspirina e ibuprofeno en MolDesign",
            script=[
                call("compute_properties", {"name": "aspirina"}, "cp-1"),
                call("compute_properties", {"name": "ibuprofeno"}, "cp-2"),
            ],
            final="Aspirina TPSA 63.6 vs Ibuprofeno TPSA 37.3 (diferencia 26.3 unidades).",
        )
        assert "[dato no verificado]" not in res_delta_ok["text"]

        res_delta_bad = await h.say(
            "Compara TPSA aspirina e ibuprofeno",
            script=[
                call("compute_properties", {"name": "aspirina"}, "cp-3"),
                call("compute_properties", {"name": "ibuprofeno"}, "cp-4"),
            ],
            final="Diferencia calculada errónea: 11.50 unidades.",
        )
        assert "[dato no verificado]" in res_delta_bad["text"]

        # Arbitrary-length sha256 truncation (7-char and 14-char) and anti-target max_per_panel (10)
        res_sha_limit = await h.say(
            "Lista anti-dianas y dime cuántas caben en un panel de selectividad para 8T69",
            script=[
                call("get_run_receipt", {"task_id": TASK}, "gr-1"),
                call("list_anti_targets", {}, "at-2"),
            ],
            final="Receptor sha256 8fc027c… y 8fc027ca000000…. Puedes elegir hasta 10 anti-dianas.",
        )
        assert h.tool_results[1]["max_per_panel"] == 10
        assert "[dato no verificado]" not in res_sha_limit["text"]

        res_iter_bounds = await h.say(
            "¿Qué pasa si quiero proponer una iteración de 15 moléculas?",
            script=[],
            final=(
                "El límite de propose_iteration es de 1 a 12 moléculas (mínimo 1, máximo 12), "
                "umbral entre -30 y 0 kcal/mol y tiempos 30 a 1800 s (presupuesto 60 a 7200 s). "
                "Con 15 no cabe en una tarjeta."
            ),
        )
        assert "[dato no verificado]" not in res_iter_bounds["text"]
