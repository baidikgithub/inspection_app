"""Tests for the /sync endpoint: idempotency, conflicts, validation, pulls and retries."""

import uuid

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app

CLIENT = "device-test"


@pytest.fixture
def app():
    return create_app(Settings(database_url="sqlite://", enable_debug_endpoints=True))


@pytest.fixture
def client(app):
    return TestClient(app)


def op(type_, entity_id, payload=None, base_version=None, op_id=None):
    return {
        "op_id": op_id or str(uuid.uuid4()),
        "type": type_,
        "entity_id": entity_id,
        "base_version": base_version,
        "payload": payload or {},
    }


def sync(client, ops, last_pulled_seq=0, client_id=CLIENT, expect=200):
    r = client.post("/sync", json={"client_id": client_id, "last_pulled_seq": last_pulled_seq, "ops": ops})
    assert r.status_code == expect, r.text
    return r.json()


def create(client, entity_id=None, **fields):
    entity_id = entity_id or str(uuid.uuid4())
    payload = {"site_name": "Pump Station 4", **fields}
    res = sync(client, [op("create", entity_id, payload)])["results"][0]
    assert res["status"] == "applied"
    return res["server_record"]


# --- basic apply -----------------------------------------------------------


def test_create_assigns_version_1_and_seq(client):
    rec = create(client, inspector="Asha", status="passed")
    assert rec["version"] == 1
    assert rec["seq"] >= 1
    assert rec["inspector"] == "Asha"
    assert rec["updated_by"] == CLIENT


def test_update_with_current_version_is_applied(client):
    rec = create(client)
    res = sync(client, [op("update", rec["id"], {"notes": "Valve leaking"}, base_version=1)])["results"][0]
    assert res["status"] == "applied"
    assert res["server_record"]["version"] == 2
    assert res["server_record"]["notes"] == "Valve leaking"
    assert res["server_record"]["site_name"] == "Pump Station 4"  # untouched fields kept


def test_delete_is_soft_and_repeat_delete_is_noop(client):
    rec = create(client)
    res = sync(client, [op("delete", rec["id"], base_version=1)])["results"][0]
    assert res["status"] == "applied"
    assert res["server_record"]["deleted"] is True
    again = sync(client, [op("delete", rec["id"], base_version=1)])["results"][0]
    assert again["status"] == "applied"
    assert again["server_record"]["version"] == 2  # not bumped again
    assert client.get("/inspections").json() == []


# --- idempotency -----------------------------------------------------------


def test_same_op_id_is_applied_only_once(client):
    entity_id = str(uuid.uuid4())
    the_op = op("create", entity_id, {"site_name": "Bridge 9"})

    first = sync(client, [the_op])["results"][0]
    second = sync(client, [the_op])["results"][0]

    assert first["status"] == "applied" and first["replayed"] is False
    assert second["status"] == "applied" and second["replayed"] is True
    assert second["server_record"] == first["server_record"]
    assert len(client.get("/inspections").json()) == 1


def test_replayed_update_does_not_bump_version_twice(client):
    rec = create(client)
    upd = op("update", rec["id"], {"status": "failed"}, base_version=1)
    sync(client, [upd])
    res = sync(client, [upd])["results"][0]
    assert res["replayed"] is True
    assert res["status"] == "applied"  # NOT a conflict, even though server is now at v2
    assert client.get(f"/inspections/{rec['id']}").json()["version"] == 2


def test_duplicate_op_inside_one_batch(client):
    entity_id = str(uuid.uuid4())
    the_op = op("create", entity_id, {"site_name": "Depot"})
    results = sync(client, [the_op, the_op])["results"]
    assert [r["replayed"] for r in results] == [False, True]


def test_create_update_delete_of_same_record_in_one_batch(client):
    eid = str(uuid.uuid4())
    other = str(uuid.uuid4())
    results = sync(
        client,
        [
            op("create", eid, {"site_name": "Batch site"}),
            op("create", other, {"site_name": "Other"}),
            op("update", eid, {"notes": "v2"}, base_version=1),
            op("update", eid, {"notes": "stale"}, base_version=1),
        ],
    )["results"]
    assert [r["status"] for r in results] == ["applied", "applied", "applied", "conflict"]
    rec = client.get(f"/inspections/{eid}").json()
    assert rec["version"] == 2 and rec["notes"] == "v2"
    # every changed record gets its own seq, and the last-changed record has the highest
    assert rec["seq"] > client.get(f"/inspections/{other}").json()["seq"]


# --- conflicts -------------------------------------------------------------


def test_stale_base_version_returns_conflict_with_server_copy(client):
    rec = create(client)
    sync(client, [op("update", rec["id"], {"notes": "from device A"}, base_version=1)], client_id="device-a")

    res = sync(client, [op("update", rec["id"], {"notes": "from device B"}, base_version=1)], client_id="device-b")[
        "results"
    ][0]

    assert res["status"] == "conflict"
    assert "changed by someone else" in res["message"]
    assert res["server_record"]["notes"] == "from device A"
    assert res["server_record"]["version"] == 2
    # the losing write must not have been applied
    assert client.get(f"/inspections/{rec['id']}").json()["notes"] == "from device A"


def test_conflict_resolved_by_rebasing_on_server_version(client):
    """'Keep mine' in the UI: resend the local values based on the server's version."""
    rec = create(client)
    client.post(f"/debug/inspections/{rec['id']}/office-edit")
    conflict = sync(client, [op("update", rec["id"], {"notes": "mine"}, base_version=1)])["results"][0]
    assert conflict["status"] == "conflict"

    server_version = conflict["server_record"]["version"]
    res = sync(client, [op("update", rec["id"], {"notes": "mine"}, base_version=server_version)])["results"][0]
    assert res["status"] == "applied"
    assert res["server_record"]["notes"] == "mine"


def test_update_after_server_delete_is_conflict(client):
    rec = create(client)
    sync(client, [op("delete", rec["id"], base_version=1)], client_id="device-a")
    res = sync(client, [op("update", rec["id"], {"notes": "x"}, base_version=1)], client_id="device-b")["results"][0]
    assert res["status"] == "conflict"
    assert res["server_record"]["deleted"] is True


def test_create_with_existing_id_is_conflict(client):
    rec = create(client)
    res = sync(client, [op("create", rec["id"], {"site_name": "Other"})])["results"][0]
    assert res["status"] == "conflict"
    assert res["server_record"]["site_name"] == "Pump Station 4"


# --- validation and partial batches ----------------------------------------


def test_invalid_payload_is_rejected_but_rest_of_batch_applies(client):
    good_id, bad_id = str(uuid.uuid4()), str(uuid.uuid4())
    results = sync(
        client,
        [
            op("create", bad_id, {"site_name": "   "}),
            op("create", good_id, {"site_name": "Good site"}),
            op("create", str(uuid.uuid4()), {"site_name": "x", "status": "exploded"}),
            op("create", str(uuid.uuid4()), {"site_name": "x", "unknown_field": 1}),
        ],
    )["results"]
    assert [r["status"] for r in results] == ["rejected", "applied", "rejected", "rejected"]
    assert results[0]["message"].startswith("Invalid data")
    assert [r["id"] for r in client.get("/inspections").json()] == [good_id]


def test_update_missing_record_is_rejected(client):
    res = sync(client, [op("update", "does-not-exist", {"notes": "x"}, base_version=1)])["results"][0]
    assert res["status"] == "rejected"


def test_update_without_base_version_is_rejected(client):
    rec = create(client)
    res = sync(client, [op("update", rec["id"], {"notes": "x"})])["results"][0]
    assert res["status"] == "rejected"
    assert "base_version" in res["message"]


def test_malformed_request_is_422(client):
    r = client.post("/sync", json={"client_id": CLIENT, "ops": [{"type": "explode"}]})
    assert r.status_code == 422


# --- pull ------------------------------------------------------------------


def test_pull_returns_only_changes_after_cursor(client):
    a = create(client, site_name="A")
    first = sync(client, [], last_pulled_seq=0)
    assert [c["id"] for c in first["changes"]] == [a["id"]]
    cursor = first["server_seq"]

    assert sync(client, [], last_pulled_seq=cursor)["changes"] == []

    b = create(client, site_name="B")
    later = sync(client, [], last_pulled_seq=cursor)
    assert [c["id"] for c in later["changes"]] == [b["id"]]


def test_pull_includes_deletions_as_tombstones(client):
    rec = create(client)
    cursor = sync(client, [])["server_seq"]
    sync(client, [op("delete", rec["id"], base_version=1)], client_id="other")
    changes = sync(client, [], last_pulled_seq=cursor)["changes"]
    assert changes[0]["id"] == rec["id"] and changes[0]["deleted"] is True


# --- retries (chaos) -------------------------------------------------------


def set_chaos(client, fail=0.0, lose=0.0):
    r = client.put("/debug/chaos", json={"fail_rate": fail, "lose_response_rate": lose, "delay_ms": 0})
    assert r.status_code == 200


def test_retry_after_outage_applies_once(client):
    entity_id = str(uuid.uuid4())
    the_op = op("create", entity_id, {"site_name": "Retry site"})

    set_chaos(client, fail=1.0)
    sync(client, [the_op], expect=503)
    assert client.get("/inspections").json() == []  # outage: nothing saved

    set_chaos(client, fail=0.0)
    res = sync(client, [the_op])["results"][0]
    assert res["status"] == "applied" and res["replayed"] is False


def test_retry_after_lost_response_does_not_double_apply(client):
    """The server saves the change, but the client never hears back and retries."""
    rec = create(client)
    upd = op("update", rec["id"], {"status": "needs_followup"}, base_version=1)

    set_chaos(client, lose=1.0)
    sync(client, [upd], expect=503)
    # The change was committed even though the client got an error.
    assert client.get(f"/inspections/{rec['id']}").json()["version"] == 2

    set_chaos(client, lose=0.0)
    res = sync(client, [upd])["results"][0]
    assert res["status"] == "applied"
    assert res["replayed"] is True
    assert client.get(f"/inspections/{rec['id']}").json()["version"] == 2  # still 2, not 3


def test_many_retries_of_same_batch_converge(client):
    ids = [str(uuid.uuid4()) for _ in range(5)]
    batch = [op("create", i, {"site_name": f"Site {n}"}) for n, i in enumerate(ids)]
    for _ in range(4):
        sync(client, batch)
    assert sorted(r["id"] for r in client.get("/inspections").json()) == sorted(ids)


# --- attribution (device ID + inspector name, no login) ---------------------


def test_changes_record_device_and_inspector_name(client):
    rid = str(uuid.uuid4())
    r = client.post(
        "/sync",
        json={"client_id": "device-a", "user_name": "  Asha  ", "ops": [op("create", rid, {"site_name": "Bridge 9"})]},
    ).json()
    rec = r["results"][0]["server_record"]
    assert rec["updated_by"] == "device-a"
    assert rec["updated_by_name"] == "Asha"  # trimmed


def test_conflict_tells_who_changed_it(client):
    rid = str(uuid.uuid4())
    client.post("/sync", json={"client_id": "device-a", "user_name": "Asha", "ops": [op("create", rid, {"site_name": "X"})]})
    client.post(
        "/sync",
        json={"client_id": "device-a", "user_name": "Asha", "ops": [op("update", rid, {"notes": "a"}, base_version=1)]},
    )
    res = client.post(
        "/sync",
        json={"client_id": "device-b", "user_name": "Ola", "ops": [op("update", rid, {"notes": "b"}, base_version=1)]},
    ).json()["results"][0]
    assert res["status"] == "conflict"
    assert res["server_record"]["updated_by_name"] == "Asha"
    assert res["server_record"]["updated_by"] == "device-a"


def test_user_name_is_optional_and_length_checked(client):
    rec = create(client)
    assert rec["updated_by_name"] == ""
    r = client.post("/sync", json={"client_id": CLIENT, "user_name": "x" * 101, "ops": []})
    assert r.status_code == 422


def test_existing_database_gets_new_column(tmp_path):
    """A database created before updated_by_name existed is upgraded on start-up."""
    from sqlalchemy import create_engine, text

    url = f"sqlite:///{tmp_path / 'old.db'}"
    eng = create_engine(url)
    with eng.begin() as c:
        c.execute(text(
            "CREATE TABLE inspections (id VARCHAR(64) PRIMARY KEY, site_name VARCHAR(200), inspector VARCHAR(100),"
            " status VARCHAR(20), notes TEXT, deleted BOOLEAN, version INTEGER, seq INTEGER,"
            " updated_at VARCHAR(40), updated_by VARCHAR(64))"
        ))
        c.execute(text("INSERT INTO inspections VALUES ('old-1','Old site','',  'pending','',0,1,1,'2026-01-01','dev')"))
    eng.dispose()

    c2 = TestClient(create_app(Settings(database_url=url)))
    rows = c2.get("/inspections").json()
    assert rows[0]["id"] == "old-1"
    assert rows[0]["updated_by_name"] == ""
