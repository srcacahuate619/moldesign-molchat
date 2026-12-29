"""Regression tests for Doc 22 + MolChat marathon P0/P1 fixes."""
from __future__ import annotations

import httpx
import pytest

from molchat_agent.bridge import MolDesignBridge
from molchat_agent.conversation.explain_evaluation import build_evaluation_facts, declared_limits
from molchat_agent.conversation.harness_tools import properties_tool, pubchem_tool
from molchat_agent.conversation.product_actions import prepare_batch
from molchat_agent.conversation.tools import PlatformBackend


def _bridge_for(handler) -> MolDesignBridge:
    client = httpx.AsyncClient(base_url="http://127.0.0.1:18010", transport=httpx.MockTransport(handler))
    return MolDesignBridge(base_url="http://127.0.0.1:18010", client=client, token="test-tok")


@pytest.mark.asyncio
async def test_properties_parses_qed_and_lipinski_thresholds_and_remains_backward_compatible():
    def handler_new(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/molchat-host/contract":
            return httpx.Response(200, json={"contract": "moldesign.molchat/1", "capabilities": ["properties/1"]})
        if request.url.path == "/molchat-host/properties":
            return httpx.Response(200, json={
                "contract": "properties/1",
                "canonical_smiles": "CCO",
                "source": "MolDesign / RDKit",
                "warnings": [],
                "methods": {"qed": "RDKit QED"},
                "lipinski_thresholds": {"mw_max": 500, "logp_max": 5, "hbd_max": 5, "hba_max": 10},
                "lipinski_pass": True,
                "properties": {
                    "mw": 46.07, "logp": -0.0014, "tpsa": 20.23, "hbd": 1, "hba": 1,
                    "rot_bonds": 0, "heavy_atoms": 3, "rings": 0, "qed": 0.4068,
                },
            })
        return httpx.Response(404)

    bridge_new = _bridge_for(handler_new)
    tool = properties_tool(PlatformBackend(bridge_new))
    res = await tool.execute({"name": "CCO"})
    assert res["status"] == "ok"
    assert res["properties"]["qed"] == pytest.approx(0.4068)
    assert res["lipinski_thresholds"] == {"mw_max": 500, "logp_max": 5, "hbd_max": 5, "hba_max": 10}
    assert res["lipinski_pass"] is True

    # Old host without qed / lipinski_thresholds still works
    def handler_old(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/molchat-host/contract":
            return httpx.Response(200, json={"contract": "moldesign.molchat/1", "capabilities": ["properties/1"]})
        if request.url.path == "/molchat-host/properties":
            return httpx.Response(200, json={
                "contract": "properties/1",
                "canonical_smiles": "CCO",
                "source": "MolDesign / RDKit",
                "warnings": [],
                "properties": {
                    "mw": 46.07, "logp": -0.0014, "tpsa": 20.23, "hbd": 1, "hba": 1,
                    "rot_bonds": 0, "heavy_atoms": 3, "rings": 0,
                },
            })
        return httpx.Response(404)

    bridge_old = _bridge_for(handler_old)
    res_old = await properties_tool(PlatformBackend(bridge_old)).execute({"name": "CCO"})
    assert res_old["status"] == "ok"
    assert "qed" not in res_old["properties"]


def test_explain_evaluation_flags_calibration_receptor_hash_mismatch():
    job = {
        "status": "SUCCESS",
        "result": {
            "affinity_kcal": -9.58,
            "target_name": "8T69",
            "docking_protocol": {
                "engine": "vina",
                "exhaustiveness": 8,
                "num_poses": 9,
                "seed": 42,
                "execution_provenance": {"receptor_sha256": "aaaa" * 16},
            },
            "target_calibracion": {
                "nivel": "calibrado",
                "resumen": "calibrado (Spearman ρ medido)",
                "respaldo": {
                    "rho": 0.3918,
                    "ic95": [0.216, 0.5404],
                    "n": 89,
                    "receptor_sha256": "8fc0" * 16,
                    "receptor_sha256_lf": "0e73" * 16,
                },
            },
        },
    }
    facts = build_evaluation_facts("t-1", job)
    assert facts["calibration"]["applies_to_this_run"] is False
    assert "no describe esta corrida" in facts["calibration"]["warning"]
    assert "NO aplica a esta corrida" in declared_limits(facts)

    # Matching LF hash passes cleanly
    job["result"]["docking_protocol"]["execution_provenance"]["receptor_sha256"] = "0e73" * 16
    facts_ok = build_evaluation_facts("t-2", job)
    assert facts_ok["calibration"]["applies_to_this_run"] is True


@pytest.mark.asyncio
async def test_pubchem_denied_includes_anti_hallucination_action_required():
    bridge = _bridge_for(lambda req: httpx.Response(403))
    async def deny():
        raise PermissionError("blocked")
    bridge.authorize_pubchem = deny  # type: ignore[method-assign]
    tool = pubchem_tool(bridge, bridge.client)
    res = await tool.execute({"name": "tetrabenazine"})
    assert res["status"] == "permission_denied"
    assert "NO inventes" in res["action_required"]


@pytest.mark.asyncio
async def test_prepare_batch_preserves_spanish_accents():
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/targets/":
            return httpx.Response(200, json=[{"pdb_id": "2X90", "disponible": True}])
        return httpx.Response(404)

    bridge = _bridge_for(handler)
    res = await prepare_batch(bridge, {
        "target_pdb_id": "2X90",
        "molecules": [{"name": "Cafeína", "smiles": "Cn1cnc2c1c(=O)n(C)c(=O)n2C"}],
    })
    assert res["status"] == "ready"
    assert res["spec"]["molecules"][0]["name"] == "Cafeína"
