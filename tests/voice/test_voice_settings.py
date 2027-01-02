"""Dictation can be switched off in the settings, and the server makes it hold."""

import json
from pathlib import Path
import time

import httpx
import pytest

from molchat_agent.config import load_config
from molchat_agent.conversation.memory import MemoryStore, PersistenciaFallida
from molchat_agent.conversation.tools import QualityBackend
from molchat_agent.providers.registry import build_registry
from molchat_agent.server.app import create_app
from molchat_agent.server.auth import mint, standalone_secret
from molchat_agent.server.settings_store import SettingsStore
from molchat_agent.server.state import ServerState

FIXTURES = Path(__file__).parent.parent / "quality" / "fixtures" / "properties.json"


# --- the store -----------------------------------------------------------------------------------


def test_defaults_and_memory_only_store():
    store = SettingsStore(None)
    assert store.get("voice_enabled") is False
    store.set("voice_enabled", True)
    assert store.get("voice_enabled") is True
    store.set("voice_enabled", False)
    assert store.get("voice_enabled") is False
    with pytest.raises(ValueError):
        store.set("voice_enabled", "no")
    with pytest.raises(ValueError):
        store.set("desconocido", True)


def test_setting_survives_a_restart_and_a_damaged_file(tmp_path):
    path = tmp_path / "settings.json"
    SettingsStore(path).set("voice_enabled", True)
    assert json.loads(path.read_text(encoding="utf-8")) == {"voice_enabled": True}
    assert SettingsStore(path).get("voice_enabled") is True

    path.write_text("{no es json", encoding="utf-8")
    assert SettingsStore(path).get("voice_enabled") is False
    path.write_text('["lista"]', encoding="utf-8")
    assert SettingsStore(path).get("voice_enabled") is False
    path.write_text('{"voice_enabled": "si", "otro": 1}', encoding="utf-8")
    store = SettingsStore(path)
    assert store.get("voice_enabled") is False
    assert store._data == {}  # a value of another type is dropped, not trusted


def test_a_setting_that_cannot_be_written_is_reported(tmp_path):
    blocker = tmp_path / "bloqueo"
    blocker.write_text("soy un archivo", encoding="utf-8")
    store = SettingsStore(blocker / "settings.json")
    with pytest.raises(PersistenciaFallida, match="No se pudo guardar"):
        store.set("voice_enabled", True)
    assert store.get("voice_enabled") is False  # memory keeps the last value that is on disk


def test_a_failed_write_leaves_no_temporary_file_behind(tmp_path):
    blocker = tmp_path / "bloqueo"
    blocker.write_text("soy un archivo", encoding="utf-8")
    store = SettingsStore(blocker / "sub" / "settings.json")
    with pytest.raises(PersistenciaFallida):
        store.set("voice_enabled", True)
    assert list(tmp_path.iterdir()) == [blocker]


# --- the endpoints ------------------------------------------------------------------------------


class _StubStreamer:
    supports_streaming = True

    def __init__(self) -> None:
        self.cancelled: list[str] = []

    async def transcribe(self, audio, *, lang="es"):
        return "hola"

    async def start_stream(self, *, lang="es"):
        return "stream-1"

    async def push_stream(self, session_id, audio_bytes, *, is_wav=False):
        return {"text": "", "committed": "", "partial": ""}

    async def finish_stream(self, session_id, trailing_bytes=b"", *, is_wav=False):
        return "hola"

    async def cancel_stream(self, session_id):
        self.cancelled.append(session_id)


def _app(tmp_path: Path, stt, settings_path: Path | None):
    registry = build_registry(load_config({"MOLCHAT_CONSENTS_FILE": str(tmp_path / "c.json")}))
    state = ServerState(
        secret=standalone_secret(),
        registry=registry,
        memory=MemoryStore(tmp_path / "mem.db"),
        backend=QualityBackend(FIXTURES),
        stt=stt,
        settings=SettingsStore(settings_path),
    )
    return state, create_app(state, allowed_hosts=("testserver",))


def _headers(state: ServerState, scopes: set[str]) -> dict[str, str]:
    return {"Authorization": f"Bearer {mint(state.secret, 'operador', scopes, 600)}"}


@pytest.mark.asyncio
async def test_dictation_is_off_by_default_until_explicitly_granted_and_persists(tmp_path):
    state, app = _app(tmp_path, _StubStreamer(), tmp_path / "settings.json")
    headers = _headers(state, {"read", "transcribe"})
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://testserver") as client:
        before = await client.get("/v1/settings/voice", headers=headers)
        assert before.status_code == 200
        assert before.json() == {
            "enabled": False,
            "supported": True,
            "stt": "local",
            "available": False,
            "reason": None,
        }

        refused = await client.post("/v1/transcribe", headers={**headers, "Content-Type": "audio/wav"},
                                    content=b"RIFF-audio")
        assert refused.status_code == 403
        assert "desactivado" in refused.json()["error"]
        refused_stream = await client.post("/v1/transcribe/stream", headers=headers, json={"lang": "es"})
        assert refused_stream.status_code == 403

        on = await client.put("/v1/settings/voice", headers={**headers, "Content-Type": "application/json"},
                              json={"enabled": True})
        assert on.status_code == 200
        assert on.json() == {
            "enabled": True,
            "supported": True,
            "stt": "local",
            "available": True,
            "reason": None,
        }

    # Another process of the sidecar reads the granted setting.
    assert SettingsStore(tmp_path / "settings.json").get("voice_enabled") is True

    state2, app2 = _app(tmp_path, _StubStreamer(), tmp_path / "settings.json")
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app2), base_url="http://testserver") as client:
        again = await client.get("/v1/settings/voice", headers=_headers(state2, {"read"}))
        assert again.json()["enabled"] is True
        off = await client.put("/v1/settings/voice", headers={**_headers(state2, {"read", "transcribe"}),
                                                              "Content-Type": "application/json"},
                               json={"enabled": False})
        assert off.json() == {
            "enabled": False,
            "supported": True,
            "stt": "local",
            "available": False,
            "reason": None,
        }


@pytest.mark.asyncio
async def test_availability_tells_why_the_microphone_stays_hidden(tmp_path):
    state, app = _app(tmp_path, None, None)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://testserver") as client:
        no_motor = await client.get("/v1/settings/voice", headers=_headers(state, {"read", "transcribe"}))
        assert no_motor.json() == {
            "enabled": False,
            "supported": False,
            "stt": "none",
            "available": False,
            "reason": "motor",
        }

    state2, app2 = _app(tmp_path, _StubStreamer(), None)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app2), base_url="http://testserver") as client:
        # The host granted no `transcribe` to this session: dictation stays off for it.
        no_grant = await client.get("/v1/settings/voice", headers=_headers(state2, {"read"}))
        assert no_grant.json() == {
            "enabled": False,
            "supported": False,
            "stt": "local",
            "available": False,
            "reason": "permiso",
        }
        # The endpoints need a session; a token cannot even be minted without any scope.
        unauthenticated = await client.get("/v1/settings/voice")
        assert unauthenticated.status_code == 401


@pytest.mark.asyncio
async def test_only_a_boolean_is_accepted(tmp_path):
    state, app = _app(tmp_path, _StubStreamer(), None)
    headers = {**_headers(state, {"read"}), "Content-Type": "application/json"}
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://testserver") as client:
        for body in ({"enabled": "no"}, {"enabled": 1}, {}, {"enabled": True, "otro": 1}):
            bad = await client.put("/v1/settings/voice", headers=headers, json=body)
            assert bad.status_code == 400
        assert (await client.get("/v1/settings/voice", headers=headers)).json()["enabled"] is False


@pytest.mark.asyncio
async def test_switching_dictation_off_ends_a_dictation_in_progress(tmp_path):
    streamer = _StubStreamer()
    state, app = _app(tmp_path, streamer, None)
    state.settings.set("voice_enabled", True)
    headers = _headers(state, {"read", "transcribe"})
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://testserver") as client:
        started = await client.post("/v1/transcribe/stream", headers=headers, json={"lang": "es"})
        assert started.status_code == 200
        assert state.voice_streams
        off = await client.put("/v1/settings/voice", headers={**headers, "Content-Type": "application/json"},
                              json={"enabled": False})
        assert off.status_code == 200
    assert state.voice_streams == {}
    assert streamer.cancelled == ["stream-1"]


@pytest.mark.asyncio
async def test_pruning_stale_voice_streams_cancels_the_underlying_handle(tmp_path):
    streamer = _StubStreamer()
    state, app = _app(tmp_path, streamer, None)
    state.settings.set("voice_enabled", True)
    headers = _headers(state, {"read", "transcribe"})
    state.voice_streams["stale-1"] = ("operador", "es", None, time.monotonic() - 300.0)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://testserver") as client:
        started = await client.post("/v1/transcribe/stream", headers=headers, json={"lang": "es"})
        assert started.status_code == 200
    assert "stale-1" not in state.voice_streams
    assert "stale-1" in streamer.cancelled
