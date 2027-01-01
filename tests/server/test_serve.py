"""Standalone wiring: loopback-only bind, token modes, static UI."""

import httpx
import pytest

from molchat_agent.config import MolChatConfig
from molchat_agent.server.auth import verify
from molchat_agent.server.serve import (
    build_server,
    find_ui_dist,
    validate_bind_host,
)


def test_only_loopback_binds():
    for host in ("127.0.0.1", "localhost", "::1", "LOCALHOST"):
        assert validate_bind_host(host) == host
    for host in ("0.0.0.0", "192.168.1.10", "example.com", ""):
        with pytest.raises(ValueError, match="loopback"):
            validate_bind_host(host)


def test_modo_host_no_usa_token_fijo_heredado(tmp_path, monkeypatch):
    # Una variable del entorno no debe sustituir la sesión de la cuenta activa.
    monkeypatch.setattr('molchat_agent.server.serve.faster_whisper_available', lambda: False)
    monkeypatch.setattr('molchat_agent.server.serve.native_tinyasr_ready', lambda *_a, **_kw: False)
    monkeypatch.setattr('molchat_agent.server.serve.is_tinyasr_ready', lambda *_a, **_kw: False)
    config = MolChatConfig(host_secret='test-host-secret', moldesign_token='test-old-token',
                           memory_file=tmp_path / 'mem.db', exec_store=tmp_path / 'exec.db',
                           consents_file=tmp_path / 'consents.json')
    served = build_server(config)
    assert served.bridge.token is None
    assert served.state.stt is None


def test_standalone_build_mints_a_verifiable_token(tmp_path, monkeypatch):
    monkeypatch.setattr("molchat_agent.server.serve.native_tinyasr_ready", lambda *_a, **_kw: False)
    monkeypatch.setattr("molchat_agent.server.serve.is_tinyasr_ready", lambda *_a, **_kw: False)
    served = build_server(MolChatConfig(
        memory_file=tmp_path / "mem.db", exec_store=tmp_path / "exec.db"))
    assert served.token is not None
    session = verify(served.secret, served.token)
    assert session.allows("read", "chat", "plan", "approve", "cancel", "transcribe")
    # STT: local faster-whisper fallback when importable (Fase 4 closure);
    # None only when neither the platform token nor the local model exists.
    from molchat_agent.voice.local_whisper import faster_whisper_available
    assert (served.state.stt is None) == (not faster_whisper_available())


def test_tinyasr_selected_when_local_assets_exist(tmp_path, monkeypatch):
    from molchat_agent.voice.tinyasr import TinyASRSTT

    monkeypatch.setattr("molchat_agent.server.serve.native_tinyasr_ready", lambda *_a, **_kw: False)
    monkeypatch.setattr("molchat_agent.server.serve.is_tinyasr_ready", lambda *_a, **_kw: True)
    monkeypatch.setattr("molchat_agent.server.serve.faster_whisper_available", lambda: False)
    served = build_server(MolChatConfig(
        memory_file=tmp_path / "mem.db",
        exec_store=tmp_path / "exec.db",
        tinyasr_dir=tmp_path / "tinyasr",
    ))
    assert isinstance(served.state.stt, TinyASRSTT)


def test_native_tinyasr_is_preferred_over_the_node_worker(tmp_path, monkeypatch):
    """The native library needs neither Node.js nor a browser: it is the one a user's machine has."""
    from molchat_agent.voice.tinyasr import TinyASRSTT
    from molchat_agent.voice.tinyasr_native import TinyASRNativeSTT

    monkeypatch.setattr("molchat_agent.server.serve.native_tinyasr_ready", lambda *_a, **_kw: True)
    monkeypatch.setattr("molchat_agent.server.serve.is_tinyasr_ready", lambda *_a, **_kw: True)
    monkeypatch.setattr("molchat_agent.server.serve.faster_whisper_available", lambda: False)
    served = build_server(MolChatConfig(
        memory_file=tmp_path / "mem.db",
        exec_store=tmp_path / "exec.db",
        tinyasr_dir=tmp_path / "tinyasr",
    ))
    assert isinstance(served.state.stt, TinyASRNativeSTT)
    assert not isinstance(served.state.stt, TinyASRSTT)


def test_hosted_build_uses_shared_secret_and_no_token(tmp_path):
    served = build_server(MolChatConfig(
        host_secret="test-host-secret",
        memory_file=tmp_path / "mem.db", exec_store=tmp_path / "exec.db"))
    assert served.token is None
    assert served.secret == b"test-host-secret"


def test_hosted_mode_never_adds_faster_whisper(tmp_path, monkeypatch):
    """The host owns speech recognition in hosted mode: faster-whisper would fetch its
    weights from Hugging Face on first use without anyone asking. Standalone keeps it."""
    created: list[object] = []

    class _FakeLocalWhisper:
        def __init__(self, *args: object, **kwargs: object) -> None:
            created.append(self)

    monkeypatch.setattr("molchat_agent.server.serve.LocalWhisperSTT", _FakeLocalWhisper)
    monkeypatch.setattr("molchat_agent.server.serve.native_tinyasr_ready", lambda *_a, **_kw: False)
    monkeypatch.setattr("molchat_agent.server.serve.is_tinyasr_ready", lambda *_a, **_kw: False)
    monkeypatch.setattr("molchat_agent.server.serve.faster_whisper_available", lambda: True)

    hosted = build_server(MolChatConfig(
        host_secret="test-host-secret",
        memory_file=tmp_path / "mem.db", exec_store=tmp_path / "exec.db"))
    assert hosted.state.stt is None
    assert created == []

    legacy_hosted = build_server(MolChatConfig(
        moldesign_token="test-old-token",
        memory_file=tmp_path / "mem2.db", exec_store=tmp_path / "exec2.db"))
    assert legacy_hosted.state.stt is not None
    assert created == []

    standalone = build_server(MolChatConfig(
        memory_file=tmp_path / "mem3.db", exec_store=tmp_path / "exec3.db"))
    assert standalone.state.stt is not None
    assert len(created) == 1


def test_cloud_stt_selected_only_when_explicitly_enabled(tmp_path):
    from molchat_agent.voice.cloud_stt import CloudSTT

    full = MolChatConfig(memory_file=tmp_path / "mem.db",
                         exec_store=tmp_path / "exec.db",
                         moldesign_token="test-token",
                         cloud_stt_enabled=True,
                         cloud_stt_base_url="https://stt.example.com/v1",
                         cloud_stt_api_key="test-key",
                         cloud_stt_model="whisper-1")
    assert isinstance(build_server(full).state.stt, CloudSTT)
    off = MolChatConfig(memory_file=tmp_path / "mem.db",
                        exec_store=tmp_path / "exec.db",
                        moldesign_token="test-token")
    assert not isinstance(build_server(off).state.stt, CloudSTT)
    incomplete = MolChatConfig(memory_file=tmp_path / "mem.db",
                               exec_store=tmp_path / "exec.db",
                               cloud_stt_enabled=True)
    assert not isinstance(build_server(incomplete).state.stt, CloudSTT)


def test_find_ui_dist_prefers_explicit(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)  # no ./ui/dist here
    good = tmp_path / "dist"
    (good / "assets").mkdir(parents=True)
    (good / "index.html").write_text("<html></html>", encoding="utf-8")
    assert find_ui_dist(str(good)) == good
    assert find_ui_dist(str(tmp_path / "missing")) is None
    empty = tmp_path / "empty"
    empty.mkdir()
    assert find_ui_dist(str(empty)) is None
    assert find_ui_dist("") is None


@pytest.mark.asyncio
async def test_static_ui_served_and_traversal_blocked(tmp_path):
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<html>UI</html>", encoding="utf-8")
    (dist / "assets" / "app.js").write_text("console.log(1)", encoding="utf-8")
    served = build_server(MolChatConfig(
        memory_file=tmp_path / "mem.db", exec_store=tmp_path / "exec.db",
        ui_dist=str(dist)))
    assert served.ui_dist == dist
    transport = httpx.ASGITransport(app=served.app)
    async with httpx.AsyncClient(transport=transport,
                                 base_url="http://127.0.0.1") as client:
        root = await client.get("/")
        assert root.status_code == 200
        assert "UI" in root.text
        assert root.headers["content-type"].startswith("text/html")
        js = await client.get("/assets/app.js")
        assert js.headers["content-type"].startswith("text/javascript")
        assert (await client.get("/no-existe")).status_code == 404
        assert (await client.get("/../mem.db")).status_code == 404
        # API routes still win over the catch-all.
        assert (await client.get("/v1/health")).status_code == 200


@pytest.mark.asyncio
async def test_api_only_without_built_ui(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)  # no ./ui/dist fallback here
    served = build_server(MolChatConfig(
        memory_file=tmp_path / "mem.db", exec_store=tmp_path / "exec.db",
        ui_dist=str(tmp_path / "missing")))
    assert served.ui_dist is None
    transport = httpx.ASGITransport(app=served.app)
    async with httpx.AsyncClient(transport=transport,
                                 base_url="http://127.0.0.1") as client:
        root = await client.get("/")
        assert root.status_code == 200
        assert "health" in root.json()
