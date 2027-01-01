"""Tests for ChemicalNormalizerV2 (offline chemical ASR normalizer v2.1)."""

from molchat_agent.voice.normalizer import (
    ChemicalNormalizerV2,
    load_default_glossary,
    load_default_normalizer,
)


def test_default_glossary_is_bundled_and_non_empty():
    glossary = load_default_glossary()
    assert len(glossary) >= 3000
    assert "ibuprofeno" in glossary
    assert "ácido acetilsalicílico" in glossary


def test_normalizer_fixes_brands_in_spanish_and_english_directly():
    norm = load_default_normalizer()
    out_es, edits_es, abst_es = norm.normalize(
        "Hola molchat, quiero que me abras el caso 1VMAT de mod design y luego ejecute Smalsi.",
        assume_domain=True,
    )
    assert "MolChat" in out_es
    assert "MolDesign" in out_es
    assert "ejecutes Molcy" in out_es
    assert abst_es == []
    assert any(e["module"] == "brand" for e in edits_es)

    out_en, _, abst_en = norm.normalize(
        "Open mold chat and export the dossier from mole design then check moldecks.",
        assume_domain=True,
    )
    assert "MolChat" in out_en
    assert "MolDesign" in out_en
    assert "Moldex" in out_en
    assert abst_en == []


def test_normalizer_fixes_chemicals_iupac_and_spanish_coarticulation():
    norm = load_default_normalizer()
    cases = [
        ("Carga el ligando Ácido, acetil, salicílico.", "ácido acetilsalicílico"),
        ("Comprueba salvo tamuel en el sitio activo.", "salbutamol"),
        ("Prepara la estructura de hermorfin antes de lanzar la corrida.", "dermorfina"),
        ("Compara la afinidad del etermovil frente al compuesto de referencia.", "de letermovir"),
        ("Carga eligándome fobarbital y calcula sus propiedades moleculares.", "mefobarbital"),
        ("Comprueba las propiedades del fragmento nitro y Midasol en la serie.", "nitroimidazol"),
        ("Reemplaza el anillo lateral por hetoxibenceno para comparar poses.", "etoxibenceno"),
        ("Calcula los descriptores con RD Kid local.", "RDKit"),
        ("Prepara el archivo de entrada usándome colocal.", "usando Meeko local"),
    ]
    for raw, expected in cases:
        out, _, _ = norm.normalize(raw, assume_domain=True)
        assert expected.lower() in out.lower(), f"{raw!r} -> {out!r} (expected {expected!r})"


def test_normalizer_preserves_everyday_spanish_and_english_negative_controls():
    norm = load_default_normalizer()
    controls = [
        "Hola muchachos, vamos a comer tacos hoy por la tarde.",
        "El molde salió perfecto del horno de la cocina.",
        "El semáforo de la esquina estuvo parpadeando toda la mañana.",
        "Let us go to the mall and chat with our friends today.",
        "Verifica si fenotrina presenta alertas de toxicidad o solubilidad.",
    ]
    for text in controls:
        out, edits, abst = norm.normalize(text, assume_domain=False)
        assert out == text
        assert edits == []
        assert abst == []
    # Even when assume_domain=True (inside MolChat voice dictation), everyday negative controls stay intact
    for text in (
        "Hola muchachos, vamos a comer tacos hoy por la tarde.",
        "El semáforo de la esquina estuvo parpadeando toda la mañana.",
    ):
        out, edits, abst = norm.normalize(text, assume_domain=True)
        assert out == text
        assert edits == []
        assert abst == []


def test_normalizer_fixes_streaming_brand_variants():
    norm = load_default_normalizer()
    out, _, _ = norm.normalize(
        "Detecta el sitio con Mall Poket, revisa mold decks y renderiza con Malsey.",
        assume_domain=True,
    )
    assert "MolPocket" in out
    assert "Moldex" in out
    assert "Molcy" in out


def test_normalizer_abstains_safely_on_close_ambiguous_drugs_and_caps_modals():
    norm = ChemicalNormalizerV2(["cloroetano", "clorometano", "calcifediol", "calcitriol"])
    out, _, abst = norm.normalize(
        "Compara clorotano y calciferiol en el receptor.",
        assume_domain=True,
        max_abstentions=2,
    )
    assert len(abst) <= 2
    assert any("cloroetano" in a["candidates"] for a in abst)
    assert "clorotano" in out
