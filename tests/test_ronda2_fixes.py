"""Pruebas de regresión de la tanda Ronda 2 (Doc 23 + Doc 24 verificados en código)."""
from __future__ import annotations

import json
import pytest

from molchat_agent.conversation.analog_tools import _evaluate_analogs_sync
from molchat_agent.conversation.evidence import redact_unverified, verify_numbers
from molchat_agent.conversation.explain_evaluation import build_evaluation_facts, evidence_values
from molchat_agent.providers.base import PlanContractError, plan_from_content


def test_evidence_protege_identificadores_sin_bypass_de_unidades():
    # Identificadores químicos/genéticos/PDB/versiones NO se censuran:
    safe_text = (
        "En el receptor 8T69 (gen SLC18A2, PDB 2X90, 1BN1, 1T69) y modelo "
        "deepseek-v4.1-flash sobre MolDesign 1.0.4, la fórmula C8H11NO3 y CHEMBL576222 "
        "con residuo TYR433A e IC95 no disparan falsos positivos."
    )
    redacted, issues = redact_unverified(safe_text, set())
    assert issues == []
    assert redacted == safe_text

    # Cifras fabricadas con unidades pegadas SIN espacio SÍ son atrapadas (evita el bug del regex de Doc 24):
    for hallucinated, expected_num in [
        ("Ki = 12nM", "12"),
        ("IC50 = 50uM", "50"),
        ("MW = 450Da", "450"),
        ("afinidad -9.5kcal/mol", "-9.5"),
        ("distancia 2.5A", "2.5"),
        ("dosis 500mg", "500"),
        ("tarda 30s", "30"),
    ]:
        problems = verify_numbers(hallucinated, set())
        assert any(expected_num in p for p in problems), f"Se escapó {hallucinated!r}: {problems}"

    # Decimales con unidad pegada verificados NO retroceden a enteros:
    ok_text, ok_issues = redact_unverified("afinidad -9.5kcal/mol y distancia 2.5A", {-9.5, 2.5})
    assert ok_issues == []
    assert ok_text == "afinidad -9.5kcal/mol y distancia 2.5A"


def test_plan_from_content_habilita_schema_2_para_bindings_y_lanza_contract_error():
    # Binding válido de esquema /2 con list_evaluations -> evaluation_status:
    raw = json.dumps({
        "steps": [
            {
                "capability": "list_evaluations",
                "arguments": {"target_pdb_id": "8T69", "page": 1, "page_size": 5},
                "rationale": "Listar corridas recientes en 8T69",
            },
            {
                "capability": "evaluation_status",
                "arguments": {"task_id": {"$from": "s1.items.0.task_id"}},
                "rationale": "Leer el estado de la corrida más reciente",
            },
        ]
    })
    plan = plan_from_content(
        raw,
        goal="Revisa la evaluación más reciente en 8T69",
        planner="test",
        allowed=["list_evaluations", "evaluation_status"],
    )
    assert plan.schema == "/2"
    assert len(plan.steps) == 2

    # Placeholder inventado sigue siendo rechazado con PlanContractError (HTTP 422, no 502):
    bad = json.dumps({
        "steps": [
            {
                "capability": "batch_status",
                "arguments": {"batch_id": "lote-reciente"},
                "rationale": "Consultar lote",
            }
        ]
    })
    with pytest.raises(PlanContractError):
        plan_from_content(
            bad,
            goal="Revisa el lote más reciente en 2X90",
            planner="test",
            allowed=["batch_status"],
        )


def test_analog_tools_usa_morgan_1024_y_declara_formula_e_isomeria():
    res = _evaluate_analogs_sync(
        [
            {"name": "n-propil", "smiles": "COc1cc2c(cc1OC)C1CC(=O)C(CCC)CN1CC2"},
            {"name": "n-butil", "smiles": "COc1cc2c(cc1OC)C1CC(=O)C(CCCC)CN1CC2"},
        ],
        parent_smiles="COc1cc2c(cc1OC)C1CC(=O)C(CC(C)C)CN1CC2",
    )
    assert res["status"] == "ok"
    assert res["fingerprint_params"] == {"kind": "Morgan", "radius": 2, "bits": 1024, "use_chirality": False}
    assert res["lipinski_thresholds"] == {"mw_max": 500, "logp_max": 5, "hbd_max": 5, "hba_max": 10}
    by_name = {c["name"]: c for c in res["candidates"]}
    assert by_name["n-propil"]["formula"] == "C18H25NO3"
    assert by_name["n-propil"]["same_formula_as_parent"] is False
    assert by_name["n-butil"]["formula"] == "C19H27NO3"
    assert by_name["n-butil"]["same_formula_as_parent"] is True


def test_explain_evaluation_acepta_receptor_sha256_validos_y_expone_hashes_en_evidencia():
    sha_crlf = "8fc027cae876631f30518b27823ce175e844bbe9e7bc10554653a7766e21468d"
    sha_lf = "0e7380d47d1dfdb0d10ca7dbf086725a29f35e856425a4a0177f5ab513e1b1ae"
    job = {
        "status": "SUCCESS",
        "result": {
            "affinity_kcal": -9.58,
            "vina_version": "1.2.7",
            "target_name": "VMAT2",
            "docking_protocol": {
                "engine": "vina",
                "exhaustiveness": 8,
                "num_poses": 9,
                "seed": 42,
                "execution_provenance": {
                    "receptor_sha256": sha_lf,
                    "poses_sha256": "a" * 64,
                },
            },
            "target_calibracion": {
                "nivel": "calibrado",
                "resumen": "Calibrado",
                "respaldo": {
                    "rho": 0.3918,
                    "ic95": [0.216, 0.5404],
                    "n": 89,
                    "panel": "US11718618B2",
                    "endpoint": "Ki",
                    "receptor_sha256": sha_crlf,
                    "receptor_sha256_validos": [sha_crlf, sha_lf],
                },
            },
            "scientific_warnings": [],
            "protocolo": {"vigente": True, "diferencias": []},
        },
    }
    facts = build_evaluation_facts("t-1", job)
    assert facts["calibration"]["applies_to_this_run"] is True
    ev = evidence_values(facts)
    assert ev["aplica a esta corrida"] == "sí"
    assert ev["receptor_sha256"] == sha_lf
    assert ev["poses_sha256"] == "a" * 64
