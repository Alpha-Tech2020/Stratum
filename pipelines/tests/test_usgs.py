"""USGS adapter and earthquake transform. Fixtures are SYNTHETIC test inputs."""

import json

import pytest

from stratum_core import schema_errors
from stratum_core.paths import data_dir
from stratum_pipelines import usgs_earthquakes as uq
from stratum_pipelines.providers import usgs


def _feature(eid, t_ms, lon, lat, depth=10.0, mag=6.1, status="reviewed"):
    return {"type": "Feature", "id": eid, "geometry": {"type": "Point", "coordinates": [lon, lat, depth]},
            "properties": {"mag": mag, "magType": "mww", "place": "Synthetic place", "time": t_ms, "updated": t_ms,
                           "url": f"https://earthquake.usgs.gov/earthquakes/eventpage/{eid}", "status": status,
                           "net": "us", "tsunami": 0, "sig": 600, "alert": None, "type": "earthquake"}}


def _fc(features, limit=20000):
    return {"type": "FeatureCollection", "metadata": {"limit": limit}, "features": features}


SQUARE = {"type": "FeatureCollection", "features": [
    {"type": "Feature", "id": "adm0:ne:AAA", "properties": {},
     "geometry": {"type": "Polygon", "coordinates": [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]]}}]}

T_1995 = 800_000_000_000   # 1995-05-08
T_2011 = 1_300_000_000_000  # 2011-03-13


def test_iso_ms_is_utc():
    assert usgs.iso_ms(0) == "1970-01-01T00:00:00.000Z"


def test_transform_partitions_by_decade_and_links_countries():
    raw = _fc([_feature("b", T_2011, 50, 50), _feature("a", T_1995, 5, 5, depth=None)])
    out = uq.transform(raw, uq.CountryLocator(SQUARE))
    assert [e["id"] for e in out["partitions"][1990]] == ["a"]
    assert [e["id"] for e in out["partitions"][2010]] == ["b"]
    a = out["partitions"][1990][0]
    assert a["entity_ids"] == ["adm0:ne:AAA"] and "depth_km" not in a["attributes"]
    assert "entity_ids" not in out["partitions"][2010][0]  # offshore: no country link, not guessed
    assert a["attributes"]["url"].endswith("/a") and a["data_class"] == "observed"
    assert not schema_errors(a, "event.schema.json")
    assert out["located"] == 1


def test_transform_dedupes_and_drops_deleted():
    f = _feature("a", T_1995, 5, 5)
    out = uq.transform(_fc([f, f, _feature("d", T_1995, 1, 1, status="deleted")]), None)
    assert out["events"] == 1 and out["duplicates_collapsed"] == 1
    g = _feature("a", T_1995, 5, 5, mag=7.0)
    with pytest.raises(ValueError, match="different content"):
        uq.transform(_fc([f, g]), None)


def test_query_limit_is_not_silently_truncated():
    with pytest.raises(usgs.UsgsFormatError, match="limit"):
        usgs.parse_collection(_fc([_feature("a", T_1995, 5, 5)], limit=1))


def test_committed_snapshot_partitions():
    root = data_dir()
    m = json.loads((root / "catalog/layers/usgs-earthquakes-m6.manifest.json").read_text())
    assert [p["key"] for p in m["encoding"]["partitions"]] == ["1990s", "2000s", "2010s", "2020s"]
    assert m["access"]["mode"] == "bundled"
    doc = json.loads((root / m["encoding"]["partitions"][2]["path"]).read_text())
    tohoku = [e for e in doc["events"] if e["time"]["instant"].startswith("2011-03-11") and e["attributes"]["magnitude"] >= 9]
    assert tohoku and all(e["attributes"]["magnitude"] >= 6 for e in doc["events"])
