"""Native TinyASR backend: audio, text and integrity rules without the library; the real
library only when it is installed (``scripts/build_tinyasr_dll.py``) and a speech clip is
named in ``MOLCHAT_TINYASR_TEST_WAV`` (its expected text, or part of it, in
``MOLCHAT_TINYASR_TEST_TEXT``)."""

import array
import os
import struct
from pathlib import Path

import pytest

from molchat_agent.voice import tinyasr_native as nat
from molchat_agent.voice.stt import STTError


def _wav(frames: int = 160, *, rate: int = 16000, channels: int = 1, bits: int = 16,
         audio_format: int = 1, extra_chunk: bytes = b"") -> bytes:
    def chunk(cid: bytes, body: bytes) -> bytes:
        return cid + struct.pack("<I", len(body)) + body + (b"\x00" if len(body) % 2 else b"")

    fmt = struct.pack("<HHIIHH", audio_format, channels, rate,
                      rate * channels * bits // 8, channels * bits // 8, bits)
    samples = struct.pack("<" + "h" * (frames * channels),
                          *([1000] * (frames * channels)))
    return b"RIFF" + struct.pack("<I", 36 + len(fmt) + len(samples)) + b"WAVE" \
        + chunk(b"fmt ", fmt) + extra_chunk + chunk(b"data", samples)


# --- audio ---------------------------------------------------------------------------------------


def test_pcm16_becomes_float_in_range():
    out = nat.pcm16_to_float32(struct.pack("<4h", 0, 16384, -16384, 32767))
    assert out.tolist() == [0.0, 0.5, -0.5, 32767 / 32768.0]
    assert nat.pcm16_to_float32(b"\x01").tolist() == []  # a dangling byte is not a sample


def test_wav_16k_mono_is_taken_as_is():
    assert len(nat.audio_to_mono_16k(_wav(160), is_wav=True)) == 160


def test_wav_stereo_44k1_is_downmixed_and_resampled():
    out = nat.audio_to_mono_16k(_wav(44100, rate=44100, channels=2), is_wav=True)
    assert len(out) == 16000
    assert set(out.tolist()) == {1000 / 32768.0}


def test_wav_with_a_leading_chunk_still_finds_the_data():
    out = nat.audio_to_mono_16k(_wav(160, extra_chunk=b"LIST" + struct.pack("<I", 4) + b"abcd"),
                                is_wav=True)
    assert len(out) == 160


@pytest.mark.parametrize("kwargs,reason", [
    ({"audio_format": 3}, "formato=3"),
    ({"bits": 32}, "bits=32"),
])
def test_wav_other_than_pcm16_is_refused(kwargs, reason):
    with pytest.raises(ValueError, match=reason):
        nat.audio_to_mono_16k(_wav(**kwargs), is_wav=True)


def test_wav_without_data_or_header_is_refused():
    with pytest.raises(ValueError, match="cabecera"):
        nat.audio_to_mono_16k(b"OGGS" + b"\x00" * 40, is_wav=True)
    with pytest.raises(ValueError, match="bloque data"):
        nat.audio_to_mono_16k(b"RIFF" + struct.pack("<I", 28) + b"WAVE" + b"fmt " + struct.pack("<I", 16) + b"\x00" * 16,
                              is_wav=True)


def test_audio_over_the_limit_is_refused():
    with pytest.raises(ValueError, match="15 MB"):
        nat.audio_to_mono_16k(b"\x00" * (nat.AUDIO_LIMIT + 1), is_wav=False)


# --- text ----------------------------------------------------------------------------------------


def test_join_words_separates_unless_joined():
    words = [{"text": "ácido,"}, {"text": "acetilsalicílico"}, {"text": "2"}, {"text": "mg", "join": True},
             {"text": "\n"}, {"text": "línea"}]
    assert nat.join_words(words) == "ácido, acetilsalicílico 2mg\nlínea"
    assert nat.join_words([{"text": ""}, {}, None]) == ""


def test_session_events_commit_partial_and_replace():
    state = {"committed": [], "open": [], "tail": []}
    nat.apply_session_events(state, '[{"type":"commit","words":[{"text":"Abre"}]}]')
    nat.apply_session_events(state, '[{"type":"partial","open":[{"text":"mol"},{"text":"chat"}],"tail":[]}]')
    assert nat.session_snapshot(state) == {"committed": "Abre", "partial": "mol chat",
                                           "text": "Abre mol chat"}
    nat.apply_session_events(state, '[{"type":"replace","words":[{"text":"Todo"}]}]')
    assert nat.session_snapshot(state) == {"committed": "Todo", "partial": "", "text": "Todo"}


@pytest.mark.parametrize("raw", [None, "", "no es json", '{"type":"commit"}', '[{"type":"commit","words":"x"}]'])
def test_session_events_ignore_what_they_do_not_understand(raw):
    state = {"committed": [{"text": "Ya"}], "open": [], "tail": []}
    nat.apply_session_events(state, raw)
    assert state == {"committed": [{"text": "Ya"}], "open": [], "tail": []}


# --- integrity -----------------------------------------------------------------------------------


def test_platform_library_names():
    assert nat.native_library_name("win32") == "tinyasr.dll"
    assert nat.native_library_name("linux") == "libtinyasr.so"
    assert nat.native_library_name("darwin") == "libtinyasr.dylib"


def test_live_session_preserves_events_across_multiple_slices():
    class _FakeEngine:
        def __init__(self) -> None:
            self.freed: list[object] = []

        def session_new(self, _lang: str):
            return "fake-handle"

        def session_push(self, _session, samples: array.array) -> list[str]:
            assert len(samples) > nat._PUSH_SLICE
            return [
                '[{"type":"commit","words":[{"text":"Abre"}]}]',
                '[{"type":"partial","open":[{"text":"MolChat"}],"tail":[]}]',
            ]

        def session_free(self, handle) -> None:
            self.freed.append(handle)

    engine = _FakeEngine()
    sess = nat._LiveSession(engine, "es")  # type: ignore[arg-type]
    try:
        snap = sess.push(array.array("f", [0.0] * (nat._PUSH_SLICE + 100)))
        assert snap == {"committed": "Abre", "partial": "MolChat", "text": "Abre MolChat"}
    finally:
        sess.release()
    assert engine.freed == ["fake-handle"]


def test_missing_assets_say_exactly_what_is_needed(tmp_path):
    assert nat.missing_native_tinyasr_assets(tmp_path) == [
        nat.LIBRARY_NAME,
        "en-es-it-pt.tzf o en-es-it-pt.tzf.gz",
        "silero_vad.onnx o silero_vad.onnx.gz",
    ]
    (tmp_path / nat.LIBRARY_NAME).write_bytes(b"MZ")
    assert nat.missing_native_tinyasr_assets(tmp_path)[0] == nat.LIBRARY_HASH_NAME
    (tmp_path / nat.LIBRARY_HASH_NAME).write_text("", encoding="utf-8")
    assert nat.missing_native_tinyasr_assets(tmp_path)[0] == nat.LIBRARY_HASH_NAME
    (tmp_path / nat.LIBRARY_HASH_NAME).write_text("ab" * 32 + f"  {nat.LIBRARY_NAME}\n", encoding="utf-8")
    (tmp_path / "en-es-it-pt.tzf.gz").write_bytes(b"\x1f\x8b")
    (tmp_path / "silero_vad.onnx").write_bytes(b"\x00")
    assert nat.missing_native_tinyasr_assets(tmp_path) == []
    assert nat.native_tinyasr_ready(tmp_path)


def test_hash_sidecar_accepts_the_sha256sum_format(tmp_path):
    (tmp_path / nat.LIBRARY_HASH_NAME).write_text(
        f"A143030339A01D88BF86938AC82EE413A19B2BAF3C093B216012B5AA0D87D815  {nat.LIBRARY_NAME}\n",
        encoding="utf-8")
    assert nat.expected_library_hash(tmp_path) == "a143030339a01d88bf86938ac82ee413a19b2baf3c093b216012b5aa0d87d815"
    (tmp_path / nat.LIBRARY_HASH_NAME).write_text("no es un hash", encoding="utf-8")
    assert nat.expected_library_hash(tmp_path) is None


def _fake_library(tmp_path: Path, digest: str | None) -> Path:
    (tmp_path / nat.LIBRARY_NAME).write_bytes(b"MZ not a library")
    if digest is not None:
        (tmp_path / nat.LIBRARY_HASH_NAME).write_text(f"{digest}  {nat.LIBRARY_NAME}\n", encoding="utf-8")
    return tmp_path


def test_library_without_its_hash_is_not_loaded(tmp_path):
    with pytest.raises(STTError, match="no tiene su hash.*build_tinyasr_dll"):
        nat._verify_library(_fake_library(tmp_path, None))


def test_library_with_another_hash_is_not_loaded(tmp_path):
    with pytest.raises(STTError, match="no coincide con su hash registrado"):
        nat._verify_library(_fake_library(tmp_path, "0" * 64))


def test_a_verified_file_that_is_not_a_library_fails_to_load(tmp_path):
    import hashlib

    directory = _fake_library(tmp_path, hashlib.sha256(b"MZ not a library").hexdigest())
    assert nat._verify_library(directory).name == nat.LIBRARY_NAME
    with pytest.raises(STTError, match=f"No se pudo cargar {nat.LIBRARY_NAME}"):
        nat._Engine(directory, beam=4, threads=1)


def test_default_threads_stay_within_bounds(monkeypatch):
    monkeypatch.delenv("MOLCHAT_TINYASR_THREADS", raising=False)
    assert 1 <= nat._default_threads() <= 4
    monkeypatch.setenv("MOLCHAT_TINYASR_THREADS", "64")
    assert nat._default_threads() == 16
    monkeypatch.setenv("MOLCHAT_TINYASR_THREADS", "dos")
    assert 1 <= nat._default_threads() <= 4


# --- the backend object, without the library -----------------------------------------------------


@pytest.mark.asyncio
async def test_backend_validates_before_touching_the_library(tmp_path):
    stt = nat.TinyASRNativeSTT(tmp_path, beam=99)
    try:
        assert stt.beam == 8
        assert stt.supports_streaming
        with pytest.raises(ValueError, match="15 MB"):
            await stt.transcribe(b"", lang="es")
        with pytest.raises(ValueError, match="es/en"):
            await stt.transcribe(b"RIFF", lang="fr")
        with pytest.raises(ValueError, match="es/en"):
            await stt.start_stream(lang="fr")
        with pytest.raises(ValueError, match="15 MB"):
            await stt.push_stream("x", b"\x00" * (nat.AUDIO_LIMIT + 1))
        with pytest.raises(STTError, match=f"no está listo; faltan: {nat.LIBRARY_NAME}"):
            await stt.library_version()
    finally:
        await stt.aclose()


@pytest.mark.asyncio
async def test_an_unknown_or_cancelled_stream_is_refused(tmp_path):
    stt = nat.TinyASRNativeSTT(tmp_path)
    try:
        with pytest.raises(STTError, match="desconocida"):
            await stt.push_stream("no-existe", b"\x00\x00" * 160)
        await stt.cancel_stream("no-existe")  # cancelling what is not open is not an error
    finally:
        await stt.aclose()


# --- the real library ----------------------------------------------------------------------------

_READY = nat.native_tinyasr_ready()
_WAV = os.environ.get("MOLCHAT_TINYASR_TEST_WAV", "")
_TEXT = os.environ.get("MOLCHAT_TINYASR_TEST_TEXT", "")


@pytest.mark.skipif(not _READY, reason="sin la biblioteca nativa de TinyASR y sus pesos")
@pytest.mark.asyncio
async def test_real_library_reports_its_version():
    stt = nat.TinyASRNativeSTT()
    try:
        assert await stt.library_version() >= 10
    finally:
        await stt.aclose()


@pytest.mark.skipif(not (_READY and _WAV and Path(_WAV).is_file()),
                    reason="sin MOLCHAT_TINYASR_TEST_WAV")
@pytest.mark.asyncio
async def test_real_library_transcribes_a_clip_by_both_paths():
    audio = Path(_WAV).read_bytes()
    stt = nat.TinyASRNativeSTT()
    try:
        whole = await stt.transcribe(audio, lang="es")
        samples = nat.audio_to_mono_16k(audio, is_wav=True)
        pcm = array.array("h", (int(max(-1.0, min(1.0, s)) * 32767) for s in samples)).tobytes()
        stream_id = await stt.start_stream(lang="es")
        seen = ""
        for offset in range(0, len(pcm), 32000):
            seen = (await stt.push_stream(stream_id, pcm[offset:offset + 32000]))["text"] or seen
        final = await stt.finish_stream(stream_id)
        assert whole or final, "the clip produced no text by either path"
        assert final == (whole or seen)
        if _TEXT:
            assert _TEXT.lower() in (whole or final).lower()
    finally:
        await stt.aclose()
