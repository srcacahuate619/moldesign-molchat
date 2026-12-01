"""Las consultas externas dicen cuánto miraron y de quién son los datos.

Los nombres de campo de los dobles son los de las API reales, comprobados contra
ellas: ``non_polymer_entity_ids`` en RCSB y ``page_meta.total_count`` en ChEMBL.
"""

import httpx
import pytest

from molchat_agent.conversation.external_science import chembl_tool, pdb_lookup_tool


class _Permitido:
    async def authorize_destination(self, service, host):
        return None


def _actividad(diana, valor="5.0"):
    return {"target_pref_name": diana, "standard_type": "Ki", "standard_value": valor, "standard_units": "nM"}


def _chembl(actividades, total, *, nombre="ASPIRIN", estado=200):
    def handle(request):
        if "/molecule" in request.url.path:
            return httpx.Response(200, json={"molecules": [
                {"molecule_chembl_id": "CHEMBL25", "pref_name": nombre}]})
        assert request.url.params["limit"] == "1000"
        return httpx.Response(estado, json={"activities": actividades, "page_meta": {"total_count": total}})

    return httpx.AsyncClient(transport=httpx.MockTransport(handle))


@pytest.mark.asyncio
async def test_la_diana_se_encuentra_aunque_no_este_entre_las_primeras_filas():
    filas = [_actividad("Otra diana")] * 40 + [_actividad("Cyclooxygenase-1")] * 15
    async with _chembl(filas, 55) as cliente:
        r = await chembl_tool(_Permitido(), cliente).execute(
            {"query": "aspirin", "target_name": "cyclooxygenase"})
    assert (r["activities_in_chembl"], r["activities_matched"], r["activities_shown"]) == (55, 15, 12)
    assert r["search_complete"] is True and r["matched_by"] == "exact_name" and r["warnings"] == []


@pytest.mark.asyncio
async def test_una_busqueda_incompleta_y_un_nombre_aproximado_se_avisan():
    async with _chembl([_actividad("Otra diana")], 5000, nombre="OTRA COSA") as cliente:
        r = await chembl_tool(_Permitido(), cliente).execute(
            {"query": "aspirin", "target_name": "cyclooxygenase"})
    assert r["activities_matched"] == 0 and r["search_complete"] is False
    assert r["matched_by"] == "first_search_result" and len(r["warnings"]) == 2


@pytest.mark.asyncio
async def test_sin_respuesta_de_actividades_no_se_informa_cero():
    async with _chembl([], 0, estado=500) as cliente:
        r = await chembl_tool(_Permitido(), cliente).execute({"query": "aspirin"})
    assert r["status"] == "unavailable" and "activities_matched" not in r


@pytest.mark.asyncio
async def test_rcsb_devuelve_los_ligandos_y_declara_los_omitidos():
    def handle(request):
        ruta = request.url.path
        if "/entry/" in ruta:
            return httpx.Response(200, json={"rcsb_entry_container_identifiers": {
                "polymer_entity_ids": ["1"], "non_polymer_entity_ids": [str(n) for n in range(2, 10)]}})
        if "/nonpolymer_entity/" in ruta:
            return httpx.Response(200, json={"pdbx_entity_nonpoly": {"comp_id": "HEM", "name": "HEME"}})
        return httpx.Response(200, json={"entity_poly": {"rcsb_mutation_count": 2},
                                         "rcsb_polymer_entity": {"pdbx_mutation": "L99A,M102Q"}})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as cliente:
        r = await pdb_lookup_tool(_Permitido(), cliente).execute({"pdb_id": "4HHB"})
    assert [l["comp_id"] for l in r["co_crystallized_ligands"]] == ["HEM"] * 6
    assert r["ligands_omitted"] == 2 and r["polymers_omitted"] == 0
    assert r["polymers"][0]["mutation_count"] == 2 and r["polymers"][0]["mutations"] == "L99A,M102Q"
