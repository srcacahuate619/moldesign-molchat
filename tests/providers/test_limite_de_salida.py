"""Límite de salida: en línea se pide lo más alto que el modelo acepte; 8 192 sólo en locales pequeños."""

import json

import httpx
import pytest

from molchat_agent.providers import base
from molchat_agent.providers.base import TurnContext, es_modelo_pequeno
from molchat_agent.providers.claude import ClaudeProvider
from molchat_agent.providers.gemini import GeminiProvider
from molchat_agent.providers.local_http import LlamaServerProvider, OllamaProvider
from molchat_agent.providers.openai_compatible import OpenAICompatibleProvider

_OK = {"choices": [{"message": {"role": "assistant", "content": "ok"}}]}


@pytest.fixture(autouse=True)
def _sin_escalones_recordados():
    base._ESCALON_ACEPTADO.clear()
    yield
    base._ESCALON_ACEPTADO.clear()


@pytest.mark.parametrize("nombre", [
    "Qwen3.5-4B-Q4_K_M.gguf", "qwen2.5:1.5b", "llama-3.2-1b-instruct", "gemma-3-270m",
    "modelos\\Qwen3-8B.gguf",
])
def test_modelos_pequenos(nombre):
    assert es_modelo_pequeno(nombre)


@pytest.mark.parametrize("nombre", [
    "qwen2.5:14b", "llama-3.3-70b", "mixtral-8x7b", "Inkling-2-Mini-Uncensored-AD-Q4_K.gguf",
    "modelo-sin-tamano", "",
])
def test_modelos_que_no_son_pequenos(nombre):
    assert not es_modelo_pequeno(nombre)


def _proveedor_remoto(client, modelo="demo"):
    return OpenAICompatibleProvider(api_key="test-key", base_url="https://api.ejemplo.test/v1",
                                    model=modelo, client=client)


async def _chatear(proveedor):
    return [e async for e in proveedor.chat(TurnContext(text="hola"))]


@pytest.mark.asyncio
async def test_en_linea_baja_de_escalon_hasta_el_que_acepta_y_lo_recuerda():
    pedidos = []

    def handle(request):
        limite = json.loads(request.content).get("max_tokens")
        pedidos.append(limite)
        if limite is not None and limite > 32_768:
            return httpx.Response(400, json={"error": {"message": "max_tokens is too large"}})
        return httpx.Response(200, json=_OK)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as client:
        await _chatear(_proveedor_remoto(client))
        assert pedidos == [262_144, 128_000, 64_000, 32_768]
        pedidos.clear()
        await _proveedor_remoto(client).chat_with_tools([{"role": "user", "content": "q"}], [])
        assert pedidos == [32_768]


@pytest.mark.asyncio
async def test_un_400_que_no_habla_del_limite_no_se_reintenta():
    pedidos = []

    def handle(request):
        pedidos.append(json.loads(request.content).get("max_tokens"))
        return httpx.Response(400, json={"error": {"message": "invalid tool schema"}})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as client:
        with pytest.raises(base.ProviderError, match="HTTP 400"):
            await _chatear(_proveedor_remoto(client))
    assert pedidos == [262_144]


@pytest.mark.asyncio
async def test_si_el_modelo_no_admite_el_campo_se_omite():
    pedidos = []

    def handle(request):
        cuerpo = json.loads(request.content)
        pedidos.append(cuerpo.get("max_tokens"))
        if "max_tokens" in cuerpo:
            return httpx.Response(400, json={"error": {
                "message": "Unsupported parameter: 'max_tokens'. Use 'max_completion_tokens'."}})
        return httpx.Response(200, json=_OK)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as client:
        await _chatear(_proveedor_remoto(client))
    assert pedidos[-1] is None


@pytest.mark.asyncio
async def test_anthropic_nunca_omite_el_campo():
    pedidos = []

    def handle(request):
        pedidos.append(json.loads(request.content).get("max_tokens"))
        return httpx.Response(400, json={"error": {"message": "max_tokens: too large"}})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as client:
        with pytest.raises(base.ProviderError, match="HTTP 400"):
            await _chatear(ClaudeProvider(api_key="test-key", model="demo", client=client))
    assert pedidos == list(base.ESCALERA_DE_SALIDA)


@pytest.mark.asyncio
async def test_gemini_pide_el_escalon_alto():
    visto = {}

    def handle(request):
        visto.update(json.loads(request.content))
        return httpx.Response(200, json={"candidates": [{"content": {"parts": [{"text": "ok"}]}}]})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as client:
        await _chatear(GeminiProvider(api_key="test-key", model="demo", client=client))
    assert visto["generationConfig"]["maxOutputTokens"] == 262_144


@pytest.mark.asyncio
@pytest.mark.parametrize("modelo, esperado", [("qwen2.5-1.5b", 8_192), ("qwen2.5-32b", None)])
async def test_llama_server_solo_acota_los_pequenos(modelo, esperado):
    vistos = []

    def handle(request):
        vistos.append(json.loads(request.content).get("max_tokens"))
        return httpx.Response(200, json=_OK)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as client:
        proveedor = LlamaServerProvider(base_url="http://127.0.0.1:8400/v1", model=modelo, client=client)
        await _chatear(proveedor)
        await proveedor.chat_with_tools([{"role": "user", "content": "q"}], [])
    assert vistos == [esperado, esperado]


@pytest.mark.asyncio
@pytest.mark.parametrize("modelo, esperado", [("qwen2.5:1.5b", 8_192), ("qwen2.5:32b", None)])
async def test_ollama_solo_acota_los_pequenos(modelo, esperado):
    visto = {}

    def handle(request):
        visto.update(json.loads(request.content))
        return httpx.Response(200, json={"message": {"content": "ok"}})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as client:
        await _chatear(OllamaProvider(base_url="http://127.0.0.1:11434", model=modelo, client=client))
    assert visto["options"].get("num_predict") == esperado
