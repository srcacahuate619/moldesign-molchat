"""Registry: routing, profiles, and active provider."""

import pytest

from molchat_agent.config import DEFAULT_PROFILE, HACKATHON_PROFILE, load_config
from molchat_agent.providers import (
    ConsentStore,
    FakeProvider,
    ProviderDisabled,
    ProviderRegistry,
    UnknownProviderError,
    build_registry,
)
from molchat_agent.providers.base import (
    HealthCheckResult,
    HealthStatus,
    ProviderConfig,
)


class _StubRemote:
    """Minimal remote provider double (no network)."""

    id = "stub-remote"
    locality = "remote"

    def __init__(self) -> None:
        self.config = ProviderConfig(base_url="https://cloud.example/v1")
        self.plans = 0

    async def health(self):
        return HealthCheckResult(status=HealthStatus.OK)

    async def plan(self, goal, catalog=None):
        self.plans += 1
        return await FakeProvider().plan(goal, catalog)

    async def chat(self, turn):
        raise NotImplementedError
        yield


class _StubMeta(_StubRemote):
    id = "meta"
    locality = "remote"


def _registry_with_stubs(profile, consents=None):
    registry = ProviderRegistry(profile=profile, consents=consents)
    registry.register(FakeProvider())
    registry.register(_StubRemote())
    registry.register(_StubMeta())
    return registry


def test_unknown_provider_raises():
    with pytest.raises(UnknownProviderError):
        ProviderRegistry().get("nope")


def test_hackathon_allows_local_and_meta_only():
    registry = _registry_with_stubs(HACKATHON_PROFILE)
    assert registry.get("fake") is not None
    assert registry.get("meta") is not None
    with pytest.raises(ProviderDisabled):
        registry.get("stub-remote")


def test_future_providers_disabled_in_hackathon_enabled_in_default(tmp_path):
    from molchat_agent.config import MolChatConfig
    from molchat_agent.providers import build_registry

    config = MolChatConfig(profile=HACKATHON_PROFILE,
                           consents_file=tmp_path / "c.json")
    hackathon = build_registry(config)
    assert "anthropic" in hackathon.ids() and "gemini" in hackathon.ids()
    with pytest.raises(ProviderDisabled):
        hackathon.get("anthropic")
    with pytest.raises(ProviderDisabled):
        hackathon.get("gemini")
    default = build_registry(MolChatConfig(profile=DEFAULT_PROFILE,
                                           consents_file=tmp_path / "c.json"))
    assert default.get("anthropic").id == "anthropic"
    assert default.get("gemini").id == "gemini"


def test_default_profile_allows_everything_registered():
    registry = _registry_with_stubs(DEFAULT_PROFILE)
    assert registry.get("stub-remote") is not None


def test_openai_compatible_options_reach_registered_provider(tmp_path):
    config = load_config({"MOLCHAT_PROFILE": "default",
                          "MOLCHAT_CONSENTS_FILE": str(tmp_path / "consents.json"),
                          "OPENAI_COMPAT_BASE_URL": "https://cloud.example/v1",
                          "OPENAI_COMPAT_JSON_MODE": "object",
                          "OPENAI_COMPAT_DISABLE_THINKING": "1"})
    provider = build_registry(config).get("openai-compatible")
    assert provider.json_mode == "object"
    assert provider.disable_thinking is True


def test_active_has_no_default_provider():
    assert _registry_with_stubs(HACKATHON_PROFILE).active_id is None
    registry = ProviderRegistry()
    registry.register(FakeProvider())
    assert registry.active_id is None  # ningún proveedor es el de por defecto


def test_set_active_validates_known_and_enabled():
    registry = _registry_with_stubs(HACKATHON_PROFILE)
    registry.set_active("fake")
    assert registry.active_id == "fake"
    with pytest.raises(ProviderDisabled):
        registry.set_active("stub-remote")
    with pytest.raises(UnknownProviderError):
        registry.set_active("nope")


@pytest.mark.asyncio
async def test_plan_routes_to_active_or_named_provider(tmp_path):
    registry = _registry_with_stubs(
        DEFAULT_PROFILE, ConsentStore(tmp_path / "c.json"))
    registry.grant("stub-remote")
    plan = await registry.plan("¿Qué receptores tengo?", provider_id="stub-remote")
    assert plan.steps[0].capability == "list_targets"
    assert registry.get("stub-remote").plans == 1


def test_build_registry_from_config():
    registry = build_registry(load_config({"MOLCHAT_PROVIDER": "fake"}))
    assert registry.profile == "default"
    assert registry.active_id == "fake"
    assert registry.ids() == ["anthropic", "deepseek", "fake", "gemini", "llama-server",
                              "meta", "nvidia", "ollama", "openai", "opencode-go",
                              "vercel-ai-gateway"]
