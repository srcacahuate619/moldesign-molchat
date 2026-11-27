"""Reusable parameterized saved plans: owner-scoped CRUD in the sidecar."""

from __future__ import annotations

from starlette.testclient import TestClient

from molchat_agent.conversation.memory import MemoryStore
from molchat_agent.providers.fake import FakeProvider
from molchat_agent.providers.registry import ProviderRegistry
from molchat_agent.server.app import create_app
from molchat_agent.server.auth import mint
from molchat_agent.server.state import ServerState

SECRET = b"test-secret-saved-plans-32-bytes"


class _DummyBackend:
    pass


def _client(tmp_path):
    reg = ProviderRegistry()
    reg.register(FakeProvider())
    reg.set_active("fake")
    state = ServerState(
        secret=SECRET,
        registry=reg,
        memory=MemoryStore(tmp_path / "mem.db"),
        backend=_DummyBackend(),  # type: ignore[arg-type]
    )
    app = create_app(state)
    return TestClient(app, base_url="http://127.0.0.1:8771")


def _headers(sub: str = "user-a") -> dict[str, str]:
    token = mint(SECRET, sub=sub, scopes=("read", "chat", "plan", "approve", "cancel"), ttl_s=600)
    return {"Authorization": f"Bearer {token}"}


def test_saved_plans_crud_and_provider_summary(tmp_path):
    client = _client(tmp_path)
    headers = _headers("user-a")

    assert client.get("/v1/saved-plans", headers=headers).json() == []

    summary = client.get("/v1/provider-summary", headers=headers)
    assert summary.status_code == 200
    assert summary.json()["active"]["id"] == "fake"
    assert summary.json()["active"]["remote"] is False

    created = client.post(
        "/v1/saved-plans",
        headers=headers,
        json={
            "name": "Barrido VMAT2",
            "description": "Serie con corte -9.0 kcal/mol",
            "kind": "iteration",
            "params": {
                "case_name": "VMAT2-serie",
                "pdb_id": "8T69",
                "ligands": ["aspirin", "ketanserin", "valbenazine"],
                "threshold_kcal": -9.0,
                "stop": "first",
                "save": True,
                "video": False,
                "preparation": True,
                "package": True,
            },
        },
    )
    assert created.status_code == 201
    plan = created.json()
    assert plan["name"] == "Barrido VMAT2"
    assert plan["params"]["pdb_id"] == "8T69"

    listed = client.get("/v1/saved-plans", headers=headers)
    assert listed.status_code == 200 and len(listed.json()) == 1

    updated = client.put(
        f"/v1/saved-plans/{plan['id']}",
        headers=headers,
        json={"params": {**plan["params"], "pdb_id": "7E2Y", "threshold_kcal": -8.5}},
    )
    assert updated.status_code == 200
    assert updated.json()["params"]["pdb_id"] == "7E2Y"

    deleted = client.delete(f"/v1/saved-plans/{plan['id']}", headers=headers)
    assert deleted.status_code == 200 and deleted.json() == {"deleted": True}
    assert client.get("/v1/saved-plans", headers=headers).json() == []


def test_saved_plans_validation(tmp_path):
    client = _client(tmp_path)
    headers = _headers("user-a")
    assert client.post("/v1/saved-plans", headers=headers, json={"name": "", "params": {}}).status_code == 400
    assert client.post("/v1/saved-plans", headers=headers, json={"name": "ok", "kind": "bad", "params": {}}).status_code == 400
    assert client.put("/v1/saved-plans/missing", headers=headers, json={"name": "x"}).status_code == 404
    assert client.delete("/v1/saved-plans/missing", headers=headers).status_code == 404
