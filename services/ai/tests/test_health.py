from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health_returns_liveness() -> None:
    response = client.get("/health")

    assert response.status_code == 200
    assert response.headers["x-request-id"]
    body = response.json()
    assert body["status"] == "ok"
    assert body["service"] == "ai"
    assert "version" in body
    assert "timestamp" in body


def test_health_preserves_safe_request_id() -> None:
    response = client.get("/health", headers={"x-request-id": "req-12345678"})

    assert response.headers["x-request-id"] == "req-12345678"


def test_health_replaces_unsafe_request_id() -> None:
    response = client.get("/health", headers={"x-request-id": "bad id with spaces"})

    assert response.headers["x-request-id"] != "bad id with spaces"


def test_unknown_route_returns_problem_details() -> None:
    response = client.get("/missing")

    assert response.status_code == 404
    body = response.json()
    assert body["status"] == 404
    assert body["title"] == "Not Found"
    assert body["instance"] == "/missing"
    assert body["requestId"]
