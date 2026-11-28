import json

import httpx
import pytest

from molchat_agent.conversation.tool_loop import Tool, _arguments, run_tool_loop
from molchat_agent.providers.base import ProviderError
from molchat_agent.providers.openai_compatible import OpenAICompatibleProvider


SCHEMA = {"type": "object", "additionalProperties": False,
          "properties": {"name": {"type": "string", "maxLength": 120}},
          "required": ["name"]}

CID_SCHEMA = {"type": "object", "additionalProperties": False, "properties": {
    "case_name": {"type": "string", "maxLength": 100},
    "cid": {"type": "integer", "minimum": 1, "maximum": 999999999999}}, "required": ["case_name", "cid"]}


@pytest.mark.parametrize("cid", [9887712, "9887712"])
def test_cid_accepts_integer_and_decimal_string(cid):
    assert _arguments(json.dumps({"case_name": "prueba2", "cid": cid}), CID_SCHEMA) == {"case_name": "prueba2", "cid": 9887712}


@pytest.mark.parametrize("cid", [True, 0, -1, 2.5, "1.5", "abc", "9" * 13])
def test_invalid_cid_is_rejected(cid):
    with pytest.raises(ValueError, match="cid"):
        _arguments(json.dumps({"case_name": "prueba2", "cid": cid}), CID_SCHEMA)


@pytest.mark.asyncio
async def test_schema_error_gives_model_actionable_feedback_before_safe_retry():
    executed = []
    class Provider:
        async def chat_with_tools(self, messages, tools):
            count = sum(entry.get("role") == "tool" for entry in messages)
            if count == 0:
                return call("verify_editor_structure", '{"case_name":"prueba2","cid":9887712,"smiles":"CCO"}', "bad")
            if count == 1:
                message = json.loads(messages[-1]["content"])["error"]
                assert "no se ejecutó" in message and "case_name, cid" in message
                return call("verify_editor_structure", '{"case_name":"prueba2","cid":9887712}', "good")
            return {"role": "assistant", "content": "Verificación terminada."}
    async def execute(args):
        executed.append(args)
        return {"status": "match"}
    await run_tool_loop(Provider(), [{"role": "user", "content": "verifica"}], [Tool("verify_editor_structure", "Verifica", CID_SCHEMA, execute)])
    assert executed == [{"case_name": "prueba2", "cid": 9887712}]


def call(name="pubchem_lookup", args='{"name":"ibuprofeno"}', call_id="call_1"):
    return {"role": "assistant", "content": None, "tool_calls": [{
        "id": call_id, "type": "function", "function": {"name": name, "arguments": args}}]}


@pytest.mark.asyncio
async def test_tool_schema_result_and_original_question_are_sent_in_one_loop():
    payloads = []
    async def handle(request):
        payload = json.loads(request.content)
        payloads.append(payload)
        if len(payloads) == 1:
            reply = call()
        else:
            assert payload["messages"][1]["content"] == "Busca ibuprofeno"
            assert payload["messages"][2]["tool_calls"][0]["id"] == "call_1"
            assert payload["messages"][3]["role"] == "tool"
            assert payload["messages"][3]["tool_call_id"] == "call_1"
            assert json.loads(payload["messages"][3]["content"])["name"] == "ibuprofeno"
            reply = {"role": "assistant", "content": "Encontré una referencia."}
        return httpx.Response(200, json={"choices": [{"message": reply}]})
    async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as client:
        provider = OpenAICompatibleProvider(base_url="http://127.0.0.1:8000/v1", model="test", client=client)
        async def lookup(args):
            return {"name": args["name"], "cid": 3672}
        result = await run_tool_loop(provider, [{"role": "system", "content": "Ayuda"},
                                                {"role": "user", "content": "Busca ibuprofeno"}],
                                     [Tool("pubchem_lookup", "Busca", SCHEMA, lookup)])
    assert result.text == "Encontré una referencia."
    assert payloads[0]["tools"][0]["function"]["parameters"] == SCHEMA
    assert payloads[0]["tool_choice"] == "auto"


@pytest.mark.asyncio
@pytest.mark.parametrize("bad_call", [call(name="unknown"), call(args='{"name":"x","extra":"y"}'), call(args="no-json")])
async def test_invalid_calls_do_not_execute(bad_call):
    invoked = []
    class Provider:
        async def chat_with_tools(self, messages, tools):
            if len(messages) == 1:
                return bad_call
            assert "no se ejecutó" in json.loads(messages[-1]["content"])["error"]
            return {"role": "assistant", "content": "Necesito más datos."}
    async def execute(args):
        invoked.append(args)
        return {}
    await run_tool_loop(Provider(), [{"role": "user", "content": "hola"}],
                        [Tool("pubchem_lookup", "Busca", SCHEMA, execute)])
    assert not invoked


@pytest.mark.asyncio
async def test_execution_failure_never_claims_no_action_or_retries():
    calls = []
    class Provider:
        async def chat_with_tools(self, messages, tools):
            if len(messages) == 1:
                return call()
            assert "No se pudo confirmar" in json.loads(messages[-1]["content"])["error"]
            return {"role": "assistant", "content": "No pude confirmar."}
    async def execute(args):
        calls.append(args)
        raise ValueError("unexpected failure after operation")
    await run_tool_loop(Provider(), [{"role": "user", "content": "hola"}],
                        [Tool("pubchem_lookup", "Busca", SCHEMA, execute)])
    assert len(calls) == 1


@pytest.mark.asyncio
async def test_repeated_call_id_and_step_limit():
    class Provider:
        async def chat_with_tools(self, messages, tools):
            return call()
    async def execute(args):
        return {"ok": True}
    tool = Tool("pubchem_lookup", "Busca", SCHEMA, execute)
    with pytest.raises(ProviderError):
        await run_tool_loop(Provider(), [{"role": "user", "content": "hola"}], [tool])
    result = await run_tool_loop(Provider(), [{"role": "user", "content": "hola"}], [tool], max_steps=1)
    assert result.exhausted


@pytest.mark.asyncio
async def test_six_step_budget_allows_four_tool_calls_and_model_summary():
    calls = []
    class Provider:
        async def chat_with_tools(self, messages, _tools):
            done = sum(1 for message in messages if message.get("role") == "tool")
            if done == 4:
                return {"role": "assistant", "content": "Acciones confirmadas."}
            return call(call_id=f"step-{done}")
    async def execute(args):
        calls.append(args)
        return {"status": "ok"}
    result = await run_tool_loop(Provider(), [{"role": "user", "content": "consulta"}],
                                 [Tool("pubchem_lookup", "Busca", SCHEMA, execute)], max_steps=6)
    assert result.text == "Acciones confirmadas." and not result.exhausted and len(calls) == 4


@pytest.mark.asyncio
async def test_ten_step_budget_allows_complex_turn_and_summary():
    calls = []
    class Provider:
        async def chat_with_tools(self, messages, _tools):
            done = sum(1 for message in messages if message.get("role") == "tool")
            if done == 8:
                return {"role": "assistant", "content": "Acciones confirmadas."}
            return call(call_id=f"step-{done}")
    async def execute(args):
        calls.append(args)
        return {"status": "ok"}
    result = await run_tool_loop(Provider(), [{"role": "user", "content": "consulta"}],
                                 [Tool("pubchem_lookup", "Busca", SCHEMA, execute)], max_steps=10)
    assert result.text == "Acciones confirmadas." and not result.exhausted and len(calls) == 8




@pytest.mark.asyncio
async def test_many_lookups_in_one_step_do_not_end_the_turn():
    """A twelve-molecule plan: the model looks all of them up at once. That used to end the turn («demasiadas llamadas»)."""
    from molchat_agent.conversation.tool_loop import MAX_CALLS_PER_STEP
    ran = []

    def batch(n, prefix):
        return {"role": "assistant", "content": None, "tool_calls": [
            {"id": f"{prefix}{i}", "type": "function", "function": {"name": "pubchem_lookup", "arguments": json.dumps({"name": f"m{i}"})}}
            for i in range(n)]}

    class Provider:
        async def chat_with_tools(self, messages, _tools):
            answered = [json.loads(m["content"]) for m in messages if m.get("role") == "tool"]
            if not answered:
                return batch(MAX_CALLS_PER_STEP + 2, "a")
            assert len(answered) == MAX_CALLS_PER_STEP + 2  # every call has its answer
            assert all("Repítela" in r["error"] for r in answered[MAX_CALLS_PER_STEP:])
            return {"role": "assistant", "content": "Listo."}

    async def execute(args):
        ran.append(args["name"])
        return {"status": "ok"}

    result = await run_tool_loop(Provider(), [{"role": "user", "content": "doce moléculas"}],
                                 [Tool("pubchem_lookup", "Busca", SCHEMA, execute)])
    assert result.text == "Listo." and len(ran) == MAX_CALLS_PER_STEP


@pytest.mark.asyncio
async def test_an_absurd_number_of_calls_still_ends_the_turn():
    from molchat_agent.conversation.tool_loop import MAX_CALLS_SEEN

    class Provider:
        async def chat_with_tools(self, messages, _tools):
            return {"role": "assistant", "content": None, "tool_calls": [
                {"id": f"x{i}", "type": "function", "function": {"name": "pubchem_lookup", "arguments": "{}"}}
                for i in range(MAX_CALLS_SEEN + 1)]}

    with pytest.raises(ProviderError):
        await run_tool_loop(Provider(), [{"role": "user", "content": "hola"}], [Tool("pubchem_lookup", "Busca", SCHEMA, lambda a: a)])


@pytest.mark.asyncio
async def test_terminal_tool_preserves_full_content_without_extra_llm_call():
    """DeepSeek-style models emit the full report alongside suggest_next_actions; do not discard it."""
    llm_calls = 0
    suggested = []
    report = (
        "1) Casos abiertos: VMAT2 y pruebas.\n"
        "2) PLIF de Ketanserina en 8T69: GLU312A a 2.91 Å.\n"
        "3) Preflight de 8T69 y 1BN1 completado.\n"
        "4) Recursos reales: GPU disponible."
    )

    class Provider:
        async def chat_with_tools(self, messages, _tools):
            nonlocal llm_calls
            llm_calls += 1
            if llm_calls == 1:
                return {
                    "role": "assistant",
                    "content": report,
                    "tool_calls": [{
                        "id": "sug-1",
                        "type": "function",
                        "function": {"name": "suggest_next_actions", "arguments": json.dumps({"name": "siguiente"})},
                    }],
                }
            raise AssertionError("Should not invoke a second LLM step after terminal_tools + content")

    async def run_suggest(args):
        suggested.append(args)
        return {"status": "ok"}

    result = await run_tool_loop(
        Provider(),
        [{"role": "user", "content": "resumen"}],
        [Tool("suggest_next_actions", "Sugiere", SCHEMA, run_suggest)],
        terminal_tools=("suggest_next_actions",),
    )
    assert llm_calls == 1
    assert len(suggested) == 1
    assert result.text == report
    assert not result.exhausted


@pytest.mark.asyncio
async def test_safety_belt_preserves_prior_report_when_final_step_is_short_epilogue():
    """Even if a non-terminal tool ran alongside a full report, a brief 'arriba' epilogue cannot drop it."""
    report = (
        "Resumen completo del laboratorio: "
        + " ".join(f"dato {i} verificado en MolDesign" for i in range(12))
    )
    calls = 0

    class Provider:
        async def chat_with_tools(self, messages, _tools):
            nonlocal calls
            calls += 1
            if calls == 1:
                return {
                    "role": "assistant",
                    "content": report,
                    "tool_calls": [call(call_id="c1")["tool_calls"][0]],
                }
            return {"role": "assistant", "content": "Ya tienes el resumen completo arriba; elige una opción."}

    async def execute(_args):
        return {"status": "ok"}

    result = await run_tool_loop(
        Provider(),
        [{"role": "user", "content": "resumen"}],
        [Tool("pubchem_lookup", "Busca", SCHEMA, execute)],
    )
    assert report in result.text
    assert "Ya tienes el resumen completo arriba" in result.text
