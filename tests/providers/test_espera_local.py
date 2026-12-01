"""Un modelo local lento no es una respuesta inválida: espera larga y mensaje que lo dice."""

import httpx
import pytest

from molchat_agent.providers import base
from molchat_agent.providers.local_http import LlamaServerProvider, OllamaProvider
from molchat_agent.providers.openai_compatible import OpenAICompatibleProvider

_LOCAL = "http://127.0.0.1:8400/v1"


@pytest.mark.asyncio
@pytest.mark.parametrize("proveedor", [
    lambda: LlamaServerProvider(base_url=_LOCAL, model="demo"),
    lambda: OllamaProvider(base_url="http://127.0.0.1:11434", model="demo"),
    lambda: OpenAICompatibleProvider(base_url=_LOCAL, model="demo"),
])
async def test_un_proveedor_local_espera_lo_que_tarda_un_equipo_modesto(proveedor):
    async with proveedor() as p:
        assert p._http.timeout.read == base.ESPERA_LOCAL_S >= 900


@pytest.mark.asyncio
async def test_agotar_la_espera_se_dice_como_tal():
    def handle(request):
        raise httpx.ReadTimeout("lento", request=request)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as client:
        proveedor = LlamaServerProvider(base_url=_LOCAL, model="demo", client=client)
        with pytest.raises(base.ProviderError, match="tiempo de espera"):
            await proveedor.chat_with_tools([{"role": "user", "content": "q"}], [])
