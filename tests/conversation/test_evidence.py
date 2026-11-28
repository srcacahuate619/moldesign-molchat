"""Evidence blocks: class, source, separation, and numeric verification."""

from molchat_agent.conversation.evidence import (
    EVIDENCE_END,
    EpistemicClass,
    Evidence,
    block_for_flow,
    context_literals,
    format_evidence,
    numbers_in,
    numeric_leaves,
    redact_unverified,
    split_flow,
    verify_numbers,
)
from molchat_agent.conversation.prompts import (
    CONCEPTUAL_SYSTEM_P1,
    PROMPT_VERSION,
)


def test_block_declares_class_source_and_label():
    text = format_evidence([Evidence(
        tool="compute_properties", label="aspirina",
        epistemic_class=EpistemicClass.CALCULATION,
        source="RDKit (descriptores sobre el SMILES dado)",
        values={"MW": "180.2 Da", "LogP": "1.31"})])
    assert "[cálculo · RDKit (descriptores sobre el SMILES dado)]" in text
    assert "compute_properties (aspirina): MW: 180.2 Da" in text


def test_error_renders_as_abstention_without_numbers():
    text = format_evidence([Evidence(
        tool="compute_properties", label="KILLMEnow",
        epistemic_class=EpistemicClass.CALCULATION,
        source="RDKit", error="SMILES inválido")])
    assert "no se obtuvo dato" in text
    assert "No inventes el valor" in text
    assert verify_numbers(text, set()) == []  # abstention makes no claims
    assert "180.2" not in text


def test_flow_block_is_closed_and_splittable():
    flow = block_for_flow("evidencia...") + "Propiedades de aspirina: ..."
    assert EVIDENCE_END in flow
    evidence, answer = split_flow(flow)
    assert evidence == "evidencia..."
    assert answer == "Propiedades de aspirina: ..."
    assert split_flow("sin marcador") == ("", "sin marcador")


def test_verify_numbers_marks_unbacked_and_clears_backed():
    assert verify_numbers("MW: 180.2 Da.", {180.2}) == []
    assert verify_numbers("MW: 180.2 Da.", set()) != []
    assert verify_numbers("sin números aquí", set()) == []
    assert verify_numbers("valor 151.19", {151.2}) == []  # tolerance


def test_quotation_and_ordinals_are_not_fabrication():
    assert numbers_in("que es 12345?") == ["12345"]
    assert verify_numbers("12345 es un número.", set(),
                          quotable=frozenset({"12345"})) == []
    assert verify_numbers("12345 es un número.", set()) != []
    assert verify_numbers("Usos:\n1. Identificar\n2. Comparar", set()) == []
    assert verify_numbers("1.5 Da cuesta.", set()) != []  # decimals count


def test_redact_keeps_quotable_and_verified():
    redacted, problems = redact_unverified(
        "MW 180.2 y 12345", {180.2}, quotable=frozenset({"12345"}))
    assert problems == [] and redacted == "MW 180.2 y 12345"
    redacted, problems = redact_unverified("MW 999.9 y 12345", set(),
                                           quotable=frozenset({"12345"}))
    assert problems != []
    assert "999.9" not in redacted and "12345" in redacted


def test_context_identifiers_survive_without_whitelisting_their_digits_as_measurements():
    prior = 'Caso "prueba 2". SMILES `CC(=O)OC1=CC=CC=C1C(=O)O`; MolDesign / RDKit 2025.09.6'
    answer = ('**1.** Caso "prueba 2"; `CC(=O)OC1=CC=CC=C1C(=O)O`. '
              'Fuente RDKit 2025.09.6. Peso inventado: 2025.09.')
    redacted, issues = redact_unverified(answer, set(), literals=frozenset(context_literals(prior)))
    assert '**1.**' in redacted and '"prueba 2"' in redacted
    assert 'CC(=O)OC1=CC=CC=C1C(=O)O' in redacted and '2025.09.6' in redacted
    assert 'Peso inventado: [dato no verificado]' in redacted and issues


def test_a_modified_structure_is_not_protected_by_context():
    prior = '`CC1=CC=CC=C1`'
    redacted, issues = redact_unverified('`CC2=CC=CC=C2`', set(), literals=frozenset(context_literals(prior)))
    assert issues and '[dato no verificado]' in redacted


def test_comma_lists_iupac_locants_and_assay_tokens_are_verified_cleanly():
    # Comma-separated ring atom indices (6,7,8) and IUPAC locants (9,10-dimetoxi) must not become floats 6.7 / 9.1
    text = (
        "Anillo: índices 6,7,8; IUPAC [(2R,3R,11bR)-9,10-dimetoxi-3-(2-metilpropil)-hexahidro]; "
        "no hay datos Ki/IC50/EC50; TPSA (Ertl 2000) y IC 95 % [0,216; 0,5404]; "
        "pose mínima −9,48 kcal/mol."
    )
    verified = {2.0, 3.0, 6.0, 7.0, 8.0, 9.0, 10.0, 11.0, 95.0, 0.216, 0.5404, -9.48}
    redacted, issues = redact_unverified(text, verified)
    assert issues == []
    assert redacted == text

    # Real fabricated number right next to protected IC50 is STILL redacted!
    bad = "IC50 medida = 42.5 nM para [(2R,3R)-2-metil]."
    redacted_bad, issues_bad = redact_unverified(bad, {2.0, 3.0})
    assert issues_bad and "IC50 medida = [dato no verificado] nM" in redacted_bad


def test_prompts_are_versioned_and_static():
    assert PROMPT_VERSION == "prompts/1"
    assert "NUNCA inventes" in CONCEPTUAL_SYSTEM_P1
    assert "{" not in CONCEPTUAL_SYSTEM_P1  # no format holes for user data


def test_numeric_leaves_splits_pubchem_iupac_locants():
    payload = {
        "IUPACName": "[(2R,3R,11bR)-9,10-dimethoxy-3-(2-methylpropyl)-2,3,4,6,7,11b-hexahydro-1H-pyrido[2,1-a]isoquinolin-2-yl]",
        "MolecularWeight": 418.6,
    }
    leaves = numeric_leaves(payload)
    for expected_int in (2.0, 3.0, 9.0, 10.0, 1.0, 4.0, 6.0, 7.0, 11.0):
        assert expected_int in leaves
    assert 9.1 not in leaves
    assert 4.6 not in leaves
    assert 7.11 not in leaves
    spanish_reply = (
        "Peso molecular: 418.6. Nombre IUPAC: "
        "[(2R,3R,11bR)-9,10-dimetoxi-3-(2-metilpropil)-2,3,4,6,7,11b-hexahidro-1H-pirido[2,1-a]isoquinolin-2-il]."
    )
    redacted, issues = redact_unverified(spanish_reply, leaves)
    assert issues == [] and redacted == spanish_reply
    bad_reply = spanish_reply + " LogP inventado: 5.42."
    redacted_bad, issues_bad = redact_unverified(bad_reply, leaves)
    assert issues_bad and "LogP inventado: [dato no verificado]." in redacted_bad


def test_consecutive_table_row_indices_survive_while_isolated_or_column2_hallucinations_redact():
    table = (
        "| # | SMILES | Nota |\n"
        "|---|---|---|\n"
        "| 1 | CCO | Real |\n"
        "| 2 | CCN | Real |\n"
        "| 3 | CCC | Score -8.50 |\n"
    )
    redacted, issues = redact_unverified(table, set())
    assert issues and "| 1 | CCO |" in redacted and "| 2 | CCN |" in redacted
    assert "Score [dato no verificado]" in redacted

    clean_table = (
        "| # | SMILES |\n"
        "| :---: | --- |\n"
        "| 1 | CCO |\n"
        "| 2 | CCN |\n"
        "| 13 | CCC |\n"
    )
    # 13 breaks the consecutive 1,2 -> 13 sequence so 13 must STILL be checked against verified numbers!
    redacted_break, issues_break = redact_unverified(clean_table, set())
    assert "| 1 | CCO |" in redacted_break and "| 2 | CCN |" in redacted_break
    assert "| [dato no verificado] | CCC |" in redacted_break and issues_break

    isolated_row = "| # | SMILES |\n|---|---|\n| 42 | CCO |\n"
    redacted_iso, issues_iso = redact_unverified(isolated_row, set())
    assert issues_iso and "| [dato no verificado] | CCO |" in redacted_iso
