from fastapi.testclient import TestClient

from stratum_api.main import app

client = TestClient(app)


def test_health():
    r = client.get("/health")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok"
    assert body["checks"]["catalog"]["layers"] >= 3


def test_layers_and_registry():
    ids = [layer["id"] for layer in client.get("/v1/catalog/layers").json()]
    assert "ne-admin0-countries" in ids
    m = client.get("/v1/catalog/layers/ne-admin0-countries").json()
    assert m["license_ids"] == ["natural-earth-public-domain"]
    assert client.get("/v1/catalog/layers/nope").status_code == 404
    lic = client.get("/v1/registry/licenses").json()["licenses"]
    assert all("commercial_use" in x for x in lic)
    variables = client.get("/v1/registry/variables").json()["variables"]
    assert any(v["source_code"] == "SP.POP.TOTL" for v in variables)
