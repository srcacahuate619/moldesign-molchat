"""Tests for local offline TinyASRSTT backend (mocked worker, zero weights in repo)."""

from pathlib import Path
import sys

import pytest

from molchat_agent.voice.local_whisper import ChainSTT
from molchat_agent.voice.stt import STTError
from molchat_agent.voice.tinyasr import (
    TinyASRSTT,
    is_tinyasr_ready,
    missing_tinyasr_assets,
)


def _touch_assets(directory: Path) -> None:
    directory.mkdir(parents=True, exist_ok=True)
    (directory / "tinyasr-relaxed.wasm").write_bytes(b"\x00asm")
    (directory / "en-es-it-pt.tzf.gz").write_bytes(b"\x1f\x8b")
    (directory / "silero_vad.onnx.gz").write_bytes(b"\x1f\x8b")


def test_missing_assets_reported_honestly(tmp_path):
    empty = tmp_path / "missing"
    missing = missing_tinyasr_assets(empty, node_executable=sys.executable)
    assert missing
    assert not is_tinyasr_ready(empty, node_executable=sys.executable)

    _touch_assets(empty)
    assert missing_tinyasr_assets(empty, node_executable=sys.executable) == []
    assert is_tinyasr_ready(empty, node_executable=sys.executable)


@pytest.mark.asyncio
async def test_tinyasr_validates_inputs_before_spawning_worker(tmp_path):
    stt = TinyASRSTT(tmp_path / "nope", node_executable=sys.executable)
    with pytest.raises(ValueError, match="15 MB"):
        await stt.transcribe(b"", lang="es")
    with pytest.raises(ValueError, match="es/en"):
        await stt.transcribe(b"RIFF-test", lang="fr")
    with pytest.raises(STTError, match="TinyASR local no está listo"):
        await stt.transcribe(b"RIFF-test", lang="es")


@pytest.mark.asyncio
async def test_tinyasr_persistent_worker_roundtrip_and_chain_close(tmp_path):
    model_dir = tmp_path / "tinyasr"
    _touch_assets(model_dir)
    fake_worker = tmp_path / "fake_worker.py"
    fake_worker.write_text(
        "import base64, json, sys\n"
        "print(json.dumps({'ready': True, 'load_ms': 1}), flush=True)\n"
        "for line in sys.stdin:\n"
        "    req = json.loads(line)\n"
        "    raw = base64.b64decode(req['wav_b64'])\n"
        "    print(json.dumps({'id': req['id'], 'text': f\"ok:{req['lang']}:{len(raw)}\"}), flush=True)\n",
        encoding="utf-8",
    )
    stt = TinyASRSTT(
        model_dir,
        beam=4,
        node_executable=sys.executable,
        worker_script=fake_worker,
    )
    chain = ChainSTT([stt])
    try:
        out_es = await chain.transcribe(b"RIFF-1234", lang="es")
        out_en = await chain.transcribe(b"RIFF-56789", lang="en")
        assert out_es == "ok:es:9"
        assert out_en == "ok:en:10"
    finally:
        await chain.aclose()
    assert stt._proc is None


@pytest.mark.asyncio
async def test_tinyasr_streaming_worker_and_http_endpoints(tmp_path):
    """Streaming endpoints emit offline-normalized text mid-speech and on finish.

    A granted, active remote provider is wired in on purpose: dictation must never ask it.
    """
    import httpx

    from molchat_agent.config import load_config
    from molchat_agent.conversation.memory import MemoryStore
    from molchat_agent.conversation.tools import QualityBackend
    from molchat_agent.providers.base import ChatEvent, ProviderConfig
    from molchat_agent.providers.registry import build_registry
    from molchat_agent.server.app import create_app
    from molchat_agent.server.auth import mint, standalone_secret
    from molchat_agent.server.state import ServerState
    from molchat_agent.voice.postprocess import normalize_voice_text

    model_dir = tmp_path / "tinyasr"
    _touch_assets(model_dir)
    fake_worker = tmp_path / "fake_stream_worker.py"
    fake_worker.write_text(
        "import base64, json, sys\n"
        "print(json.dumps({'ready': True, 'load_ms': 1, 'streaming': True}), flush=True)\n"
        "sessions = {}\n"
        "for line in sys.stdin:\n"
        "    req = json.loads(line)\n"
        "    op = req.get('op', 'transcribe')\n"
        "    sid = req.get('session_id')\n"
        "    if op == 'session_start':\n"
        "        sessions[sid] = 0\n"
        "        print(json.dumps({'id': req['id'], 'session_id': sid, 'ok': True}), flush=True)\n"
        "    elif op == 'session_push':\n"
        "        sessions[sid] = sessions.get(sid, 0) + 1\n"
        "        n = sessions[sid]\n"
        "        txt = 'abre molchat' if n == 1 else 'abre molchat y evalua clorotano'\n"
        "        print(json.dumps({'id': req['id'], 'session_id': sid, 'text': txt, 'committed': '', 'partial': txt}), flush=True)\n"
        "    elif op == 'session_finish':\n"
        "        sessions.pop(sid, None)\n"
        "        txt = 'abre molchat y evalua clorotano con dos carbonos'\n"
        "        print(json.dumps({'id': req['id'], 'session_id': sid, 'text': txt, 'committed': txt, 'partial': '', 'done': True}), flush=True)\n"
        "    elif op == 'session_cancel':\n"
        "        sessions.pop(sid, None)\n"
        "        print(json.dumps({'id': req['id'], 'session_id': sid, 'cancelled': True}), flush=True)\n",
        encoding="utf-8",
    )

    class _SpyProvider:
        id = "vercel-ai-gateway"
        locality = "remote"

        def __init__(self) -> None:
            self.config = ProviderConfig(
                api_key="test-vck-stream",
                base_url="https://ai-gateway.vercel.sh/v1",
                model="deepseek/deepseek-v4.1-flash",
            )
            self.calls = 0

        async def chat(self, turn):
            self.calls += 1
            yield ChatEvent(type="token", text="the provider was asked")
            yield ChatEvent(type="done", done=True)

    stt = TinyASRSTT(
        model_dir,
        beam=4,
        node_executable=sys.executable,
        worker_script=fake_worker,
    )
    reg = build_registry(load_config({"MOLCHAT_CONSENTS_FILE": str(tmp_path / "c.json")}))
    spy = _SpyProvider()
    reg.register(spy)
    reg.grant("vercel-ai-gateway")
    reg.set_active("vercel-ai-gateway")
    secret = standalone_secret()
    token = mint(secret, "operador", {"read", "chat", "transcribe"}, 600)
    fixtures = Path(__file__).parent.parent / "quality" / "fixtures" / "properties.json"
    state = ServerState(
        secret=secret,
        registry=reg,
        memory=MemoryStore(tmp_path / "mem.db"),
        backend=QualityBackend(fixtures),
        stt=ChainSTT([stt]),
    )
    app = create_app(state, allowed_hosts=("testserver",))
    state.settings.set("voice_enabled", True)
    headers = {"Authorization": f"Bearer {token}"}
    final_raw = "abre molchat y evalua clorotano con dos carbonos"
    expected_final = normalize_voice_text(final_raw)
    try:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://testserver",
        ) as client:
            r_start = await client.post("/v1/transcribe/stream", headers=headers, json={"lang": "es"})
            assert r_start.status_code == 200
            sid = r_start.json()["session_id"]

            r_c1 = await client.post(
                f"/v1/transcribe/stream/{sid}/chunk",
                headers={**headers, "Content-Type": "application/octet-stream"},
                content=b"\x00\x00" * 1600,
            )
            assert r_c1.status_code == 200
            assert r_c1.json()["text"] == "abre MolChat"
            assert r_c1.json()["done"] is False

            r_c2 = await client.post(
                f"/v1/transcribe/stream/{sid}/chunk",
                headers={**headers, "Content-Type": "application/octet-stream"},
                content=b"\x00\x00" * 1600,
            )
            assert r_c2.status_code == 200
            assert "MolChat" in r_c2.json()["text"]

            r_fin = await client.post(
                f"/v1/transcribe/stream/{sid}/finish",
                headers={**headers, "Content-Type": "application/octet-stream"},
                content=b"",
            )
            assert r_fin.status_code == 200
            body = r_fin.json()
            assert body["done"] is True
            assert body["raw_text"] == final_raw
            assert body["text"] == expected_final.text
            assert "llm_refined" not in body

            # Second session cancel works cleanly
            r_start2 = await client.post("/v1/transcribe/stream", headers=headers, json={"lang": "es"})
            sid2 = r_start2.json()["session_id"]
            r_del = await client.delete(f"/v1/transcribe/stream/{sid2}", headers=headers)
            assert r_del.status_code == 200
            assert r_del.json()["cancelled"] is True
    finally:
        await stt.aclose()
    assert spy.calls == 0
