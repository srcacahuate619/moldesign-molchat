"""Regression tests for SSE idle-flush keepalive and zero-arg tool observation."""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
import json

import pytest

from molchat_agent.server.events import SSE_HEADERS, SSE_KEEPALIVE, encode_event, with_sse_flush


def test_sse_headers_include_nosniff() -> None:
    assert SSE_HEADERS["Cache-Control"] == "no-cache"
    assert SSE_HEADERS["X-Accel-Buffering"] == "no"
    assert SSE_HEADERS["X-Content-Type-Options"] == "nosniff"


@pytest.mark.asyncio
async def test_with_sse_flush_emits_keepalive_without_cancelling_source() -> None:
    """When the producer pauses awaiting a host action, with_sse_flush yields an SSE
    comment quickly without cancelling the underlying async generator."""
    cancelled = False

    async def slow_source() -> AsyncIterator[bytes]:
        nonlocal cancelled
        try:
            yield encode_event({"type": "cases_list", "request_id": "abc"})
            await asyncio.sleep(0.08)
            yield encode_event({"type": "result", "result": {"ok": True}})
        except asyncio.CancelledError:
            cancelled = True
            raise

    chunks: list[bytes] = []
    async for chunk in with_sse_flush(
        slow_source(),
        flush_delay_s=0.015,
        retry_flush_s=0.04,
        keepalive_s=0.2,
    ):
        chunks.append(chunk)

    assert not cancelled
    assert SSE_KEEPALIVE in chunks
    data_events = [
        json.loads(line[5:].strip())
        for chunk in chunks
        for line in chunk.decode("utf-8").splitlines()
        if line.startswith("data:")
    ]
    assert [ev["type"] for ev in data_events] == ["cases_list", "result"]


@pytest.mark.asyncio
async def test_with_sse_flush_adds_no_overhead_to_fast_streams() -> None:
    async def fast_source() -> AsyncIterator[bytes]:
        yield encode_event({"type": "a"})
        yield encode_event({"type": "b"})

    chunks = [
        chunk
        async for chunk in with_sse_flush(
            fast_source(),
            flush_delay_s=0.2,
            retry_flush_s=0.5,
            keepalive_s=2.0,
        )
    ]
    assert SSE_KEEPALIVE not in chunks
    assert len(chunks) == 2


@pytest.mark.asyncio
async def test_zero_arg_tool_list_cases_records_real_duration_and_single_tool_end(tmp_path, monkeypatch) -> None:
    """Zero-argument tools (`args == {}`) must NOT fall through observe_tool's `else`
    branch and emit a premature bogus `tool_end` with status='' and 5ms duration."""
    from tests.server.test_lab_tools import LabChatHarness, call, events

    async with LabChatHarness(tmp_path, monkeypatch) as h:
        h.script = [call("list_cases", {}, "call-zero-1")]
        h.final = "Tienes 1 caso abierto: VMAT2."

        async def push_cases_delayed() -> None:
            for _ in range(300):
                if h.state.cases_requests:
                    req_id = next(iter(h.state.cases_requests))
                    await asyncio.sleep(0.08)
                    resp = await h.client.post(
                        f"/v1/cases-requests/{req_id}/result",
                        headers=h.headers,
                        json={"status": "ok", "cases": [{"id": "c-1", "name": "VMAT2"}]},
                    )
                    assert resp.status_code == 200
                    return
                await asyncio.sleep(0.01)
            raise AssertionError("list_cases did not register a host request")

        chat_task = asyncio.create_task(
            h.client.post("/v1/chat", headers=h.headers, json={"text": "Lista mis casos"})
        )
        await push_cases_delayed()
        resp = await chat_task
        assert resp.status_code == 200
        evs = events(resp)

        tool_ends = [
            e for e in evs
            if e.get("type") == "activity" and e.get("phase") == "tool_end" and e.get("id") == "call-zero-1"
        ]
        assert len(tool_ends) == 1, f"expected 1 tool_end, got {tool_ends}"
        assert tool_ends[0]["status"] == "ok"
        assert tool_ends[0]["duration_ms"] >= 40

        res = next(e["result"] for e in evs if e["type"] == "result")
        assert res["steps"][0]["tool"] == "list_cases"
        assert res["steps"][0]["status"] == "ok"
        assert res["steps"][0]["duration_ms"] >= 40
