"""Voice post-processing is offline: the deterministic normalizer, and no provider at all."""

from pathlib import Path

import httpx
import pytest

from molchat_agent.config import load_config
from molchat_agent.conversation.memory import MemoryStore
from molchat_agent.conversation.tools import QualityBackend
from molchat_agent.providers.base import ChatEvent, ProviderConfig
from molchat_agent.providers.registry import build_registry
from molchat_agent.server.app import create_app
from molchat_agent.server.auth import mint, standalone_secret
from molchat_agent.server.state import ServerState
from molchat_agent.voice.normalizer import ChemicalNormalizerV2
from molchat_agent.voice.postprocess import normalize_voice_text

FIXTURES = Path(__file__).parent.parent / "quality" / "fixtures" / "properties.json"


class _SpyProvider:
    """A granted, active remote provider. Dictation must never reach it."""

    id = "vercel-ai-gateway"
    locality = "remote"

    def __init__(self) -> None:
        self.config = ProviderConfig(
            api_key="test-vck-key",
            base_url="https://ai-gateway.vercel.sh/v1",
            model="deepseek/deepseek-v4.1-flash",
        )
        self.calls = 0

    async def chat(self, turn):
        self.calls += 1
        yield ChatEvent(type="token", text="the provider was asked")
        yield ChatEvent(type="done", done=True)


def _state(tmp_path: Path, stt) -> tuple[ServerState, _SpyProvider]:
    registry = build_registry(load_config({"MOLCHAT_CONSENTS_FILE": str(tmp_path / "c.json")}))
    spy = _SpyProvider()
    registry.register(spy)
    registry.grant("vercel-ai-gateway")
    registry.set_active("vercel-ai-gateway")
    state = ServerState(
        secret=standalone_secret(),
        registry=registry,
        memory=MemoryStore(tmp_path / "mem.db"),
        backend=QualityBackend(FIXTURES),
        provider_id="vercel-ai-gateway",
        stt=stt,
    )
    return state, spy


def test_empty_transcript_stays_empty():
    assert normalize_voice_text("").text == ""
    assert normalize_voice_text("   ").raw_text == "   "


def test_brand_and_chemical_terms_are_normalized_offline():
    result = normalize_voice_text("Abre molchat con salvo tamul en mod design")
    assert "MolChat" in result.text
    assert "salbutamol" in result.text
    assert "MolDesign" in result.text
    assert result.raw_text == "Abre molchat con salvo tamul en mod design"
    assert result.edits
    assert result.as_dict() == {
        "text": result.text,
        "raw_text": result.raw_text,
        "edits": result.edits,
        "abstentions": result.abstentions,
    }


def test_a_tie_is_reported_and_the_heard_word_is_kept():
    """Two terms as close to each other as to what was heard: no guess, the span is listed."""
    normalizer = ChemicalNormalizerV2(["cloroetano", "clorometano"])
    result = normalize_voice_text("Compara clorotano con la referencia", normalizer=normalizer)
    assert "clorotano" in result.text
    assert result.abstentions
    assert result.abstentions[0]["raw"].lower() == "clorotano"


def test_active_terms_and_domain_switch_are_passed_through():
    assert normalize_voice_text(" RD Kid ", assume_domain=True).text.strip() == "RDKit"
    assert "RDKit" not in normalize_voice_text(" RD Kid ", assume_domain=False).text


@pytest.mark.asyncio
async def test_server_voice_normalize_and_transcribe_details_endpoints(tmp_path):
    class _StubSTT:
        async def transcribe(self, audio, *, lang="es"):
            return "Abre molchat con salvo tamul en mod design"

    state, spy = _state(tmp_path, _StubSTT())
    app = create_app(state, allowed_hosts=("testserver",))
    state.settings.set("voice_enabled", True)
    token = mint(state.secret, "cuenta-1", {"transcribe"}, 3600)
    headers = {"Authorization": f"Bearer {token}"}

    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://testserver") as client:
        r_tr = await client.post(
            "/v1/transcribe?lang=es&details=1",
            headers={**headers, "Content-Type": "audio/wav"},
            content=b"RIFF-audio",
        )
        assert r_tr.status_code == 200
        body = r_tr.json()
        assert "MolChat" in body["text"]
        assert "salbutamol" in body["text"]
        assert "MolDesign" in body["text"]
        assert body["edits"]
        assert "llm_refined" not in body
        assert "provider_id" not in body

        r_norm = await client.post(
            "/v1/voice/normalize",
            headers={**headers, "Content-Type": "application/json"},
            json={"text": "Ejecute Smalsi para RD Kid", "lang": "es"},
        )
        assert r_norm.status_code == 200
        assert "Ejecutes Molcy" in r_norm.json()["text"]
        assert "RDKit" in r_norm.json()["text"]

    assert spy.calls == 0
