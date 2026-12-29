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


def test_hydrogen_b_bug01_notebook_pdf_soporta_bold_code_anidado_sin_crash():
    from molchat_agent.workflows.notebook import build_turn_notebook, render_turn_pdf

    nb = build_turn_notebook(
        prompt="Consulta **`codigo`** y `a*b` *c* para **`8T69`** sin romper ReportLab",
        answer=(
            "## Resumen\n\n"
            "> Cita importante con **`structural_evidence`** y `poses_sha256`.\n\n"
            "| Campo | Valor |\n|---|---|\n| Hash | **`8fc027cae876631f30518b27823ce175e844bbe9e7bc10554653a7766e21468d`** |\n"
        ),
        steps=[{"tool": "explain_evaluation", "detail": "task", "status": "ok", "duration_ms": 120}],
        evidence=[],
        references=[],
        latency_ms=120,
        verified_count=1,
        lang="es",
    )
    pdf = render_turn_pdf(nb)
    if pdf is not None:
        assert pdf.startswith(b"%PDF")
        assert len(pdf) > 500


@pytest.mark.asyncio
async def test_hydrogen_b_bug02_audit_case_preparation_lee_requisitos_reales():
    import httpx
    from molchat_agent.bridge import MolDesignBridge
    from molchat_agent.conversation.lab_tools import audit_case_preparation_tool

    real_payload = {
        "schema": "moldesign.preparacion/1",
        "alcance": "Auditor de readiness",
        "transferencia_fep_demostrada": False,
        "estado": "BLOQUEADO",
        "razon": "1 requisito imprescindible bloquea la transferencia.",
        "bloqueantes": ["entorno.metales_cofactores"],
        "en_revision": ["receptor.protonacion", "receptor.seccion_catalogo"],
        "en_revision_rutinaria": ["receptor.seccion_catalogo"],
        "solo_rutinaria": False,
        "decididos": [],
        "bloques": [
            {
                "id": "entorno",
                "estado": "BLOQUEADO",
                "solo_rutinaria": False,
                "requisitos": [
                    {
                        "clave": "entorno.metales_cofactores",
                        "etiqueta": "Metales y cofactores junto al sitio",
                        "valor": "ZN A:261 (2.0 Å)",
                        "estado": "ABSTENCION",
                        "razon": "El ligando coordina Zn retirado en preparación.",
                        "imprescindible": True,
                        "accion_recomendada": "Declarar coordinación metálica.",
                    }
                ],
            }
        ],
    }

    mid = "11111111-1111-4111-8111-111111111111"

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == f"/evaluation/dossier/{mid}/preparacion":
            return httpx.Response(200, json=real_payload)
        return httpx.Response(404)

    async with httpx.AsyncClient(base_url="http://127.0.0.1:8000", transport=httpx.MockTransport(handler)) as client:
        bridge = MolDesignBridge(client=client, token="test-tok")
        tool = audit_case_preparation_tool(bridge)
        res = await tool.execute({"molecule_id": mid})

    assert res["status"] == "ok"
    assert res["estado"] == "BLOQUEADO"
    assert res["razon"] == "1 requisito imprescindible bloquea la transferencia."
    assert res["en_revision"] == ["receptor.protonacion", "receptor.seccion_catalogo"]
    assert res["en_revision_rutinaria"] == ["receptor.seccion_catalogo"]
    assert res["total_requisitos"] == 1
    assert res["bloques"][0]["requisitos"][0]["clave"] == "entorno.metales_cofactores"
    assert res["bloques"][0]["requisitos"][0]["accion_recomendada"] == "Declarar coordinación metálica."


def test_hydrogen_b_bug03_explain_evaluation_lee_structural_evidence_posebusters():
    job = {
        "status": "SUCCESS",
        "result": {
            "affinity_kcal": -9.58,
            "vina_version": "1.2.7",
            "structural_evidence": {
                "stage_status": "passed",
                "validation_engine": "posebusters:0.6.5:dock",
                "poses_evaluated": 6,
                "poses_produced": 6,
                "poses": [
                    {"rank": 1, "status": "passed", "checks": {"bond_lengths": True, "steric_clash": True}},
                    {"rank": 2, "status": "passed", "checks": {"bond_lengths": True, "steric_clash": True}},
                ],
            },
        },
    }
    facts = build_evaluation_facts("t-pb", job)
    assert facts["posebusters_status"] == "passed"
    assert facts["posebusters"]["engine"] == "posebusters:0.6.5:dock"
    assert facts["posebusters"]["top1_checks"] == "2/2"
    ev = evidence_values(facts)
    assert "passed" in ev["PoseBusters"]
    assert "posebusters:0.6.5:dock" in ev["PoseBusters"]


def test_hydrogen_b_bug05_bloquea_bypass_3_8A_y_protege_hashes_sha256():
    from molchat_agent.conversation.evidence import numeric_leaves

    # 1) Los dígitos dentro de la fórmula C8H10N4O2 NO contaminan numeric_leaves, y 3.8A contra 4.0 se censura:
    leaves = numeric_leaves({"formula": "C8H10N4O2", "hba": 4})
    assert 8.0 not in leaves
    assert 4.0 in leaves
    redacted, issues = redact_unverified("Distancia alucinada 3.8A para cafeína C8H10N4O2.", leaves)
    assert issues, f"3.8A se escapó: {redacted}"
    assert "[dato no verificado]A" in redacted

    # 2) Hashes SHA-256 hexadecimales que empiezan por dígito + 95 % + 1024 bits NO se censuran:
    sha_crlf = "8fc027cae876631f30518b27823ce175e844bbe9e7bc10554653a7766e21468d"
    clean = f"El hash {sha_crlf} con IC del 95 % y Morgan r=2 de 1024 bits es íntegro."
    out, probs = redact_unverified(clean, set())
    assert probs == []
    assert out == clean


def test_hydrogen_b_bug08_planificador_rechaza_placeholder_y_steps_vacios():
    empty = json.dumps({"steps": [], "reason": "Enviar correos externos no existe en MolDesign."})
    with pytest.raises(PlanContractError, match="Enviar correos externos"):
        plan_from_content(empty, goal="Envía un email a la EMA", planner="test", allowed=["list_targets"])

    placeholder = json.dumps({
        "steps": [{"capability": "list_targets", "arguments": {}, "rationale": "placeholder"}]
    })
    with pytest.raises(PlanContractError, match="relleno"):
        plan_from_content(placeholder, goal="Compra 5g en Sigma", planner="test", allowed=["list_targets"])
