import json
import os
import shutil
import sqlite3
import subprocess
import sys

from fastapi.testclient import TestClient

from kataki import backups, db
from kataki.server import create_app


def test_a_backup_is_made_listed_and_restored_at_the_next_start(tmp_path, backend):
    path = tmp_path / "library.db"
    conn = db.connect(path)
    api = TestClient(
        create_app(conn, "t", llm=backend.llm, worker_delay=60, db_path=path),
        headers={"Authorization": "Bearer t"},
    )
    with api:
        api.post("/library", json={"kind": "character", "name": "Mira"})
        made = api.post("/backups").json()
        assert made["name"].startswith("library-") and made["bytes"] > 0
        api.post("/library", json={"kind": "character", "name": "Tobin"})
        assert [b["name"] for b in api.get("/backups").json()] == [made["name"]]
        assert api.post("/backups/nope.db/restore").status_code == 404
        assert api.post(f"/backups/{made['name']}/restore").status_code == 202
    conn.close()
    assert backups.apply_pending(path)
    names = [r[0] for r in sqlite3.connect(path).execute("SELECT name FROM lib_items")]
    assert names == ["Mira"]  # back to the backup
    assert any("before-restore" in b["name"] for b in backups.listing(path))  # and undoable


def _names(path):
    conn = sqlite3.connect(path)
    try:
        return [r[0] for r in conn.execute("SELECT name FROM lib_items ORDER BY id")]
    finally:
        conn.close()


def _add(conn, name):
    with conn:
        conn.execute("INSERT INTO lib_items (kind, name) VALUES ('character', ?)", (name,))


def test_a_restore_after_a_crash_keeps_the_newest_work(tmp_path):
    """The last changes may still be only in `library.db-wal`; the safety copy has them too."""
    live = tmp_path / "live.db"
    conn = db.connect(live)
    _add(conn, "Mira")
    path = tmp_path / "home" / "library.db"
    path.parent.mkdir()
    made = backups.make(conn, path)
    _add(conn, "Tobin")
    for end in ("", "-wal"):  # the files as a killed engine leaves them
        shutil.copy2(f"{live}{end}", f"{path}{end}")
    conn.close()
    backups.request_restore(path, made["name"])
    assert backups.apply_pending(path)
    assert _names(path) == ["Mira"]
    kept = next(b["name"] for b in backups.listing(path) if "before-restore" in b["name"])
    assert _names(backups.folder(path) / kept) == ["Mira", "Tobin"]
    assert not (path.parent / backups.PENDING).exists()


def test_a_damaged_backup_never_replaces_the_library(tmp_path):
    path = tmp_path / "library.db"
    conn = db.connect(path)
    _add(conn, "Mira")
    conn.close()
    backups.folder(path).mkdir()
    (backups.folder(path) / "library-20260101-000000.db").write_bytes(b"not a library" * 999)
    backups.request_restore(path, "library-20260101-000000.db")
    assert backups.apply_pending(path) is False
    assert _names(path) == ["Mira"]
    assert not (path.parent / backups.PENDING).exists()  # and it is not tried again


def test_a_damaged_library_can_still_be_replaced(tmp_path):
    path = tmp_path / "library.db"
    conn = db.connect(path)
    _add(conn, "Mira")
    made = backups.make(conn, path)
    conn.close()
    path.write_bytes(b"not a library" * 999)
    backups.request_restore(path, made["name"])
    assert backups.damaged(path)
    assert backups.apply_pending(path)
    assert _names(path) == ["Mira"] and not backups.damaged(path)
    assert any("-damaged" in b["name"] for b in backups.listing(path))  # the broken file is kept


def test_what_counts_as_a_damaged_library(tmp_path):
    path = tmp_path / "library.db"
    assert not backups.damaged(path)  # nothing there yet: a new library
    path.touch()
    assert not backups.damaged(path)
    path.unlink()
    conn = db.connect(path)
    with conn:
        for n in range(400):
            conn.execute(
                "INSERT INTO lib_items (kind, name) VALUES ('character', ?)", (f"{n}" * 90,)
            )
    backups.make(conn, path)
    conn.close()
    assert not backups.damaged(path)
    whole = path.read_bytes()
    path.write_bytes(whole[: len(whole) // 2])  # cut short by a power cut
    assert backups.damaged(path)
    path.write_bytes(b"")
    assert backups.damaged(path)


def test_the_engine_says_a_library_is_damaged_and_changes_nothing(tmp_path):
    path = tmp_path / "library.db"
    path.write_bytes(b"not a library" * 999)
    env = {**os.environ, "KATAKI_HOME": str(tmp_path), "KATAKI_TOKEN": "t", "HF_HUB_OFFLINE": "1"}
    ran = subprocess.run(
        [sys.executable, "-m", "kataki", "serve", "--db", str(path)],
        env=env, capture_output=True, text=True, timeout=60,
    )  # fmt: skip
    assert ran.returncode == 5
    assert json.loads(ran.stdout.splitlines()[1])["error"]["code"] == "LIBRARY_DAMAGED"
    assert path.read_bytes() == b"not a library" * 999


def test_old_backups_go_past_the_number_kept(tmp_path):
    conn = db.connect(tmp_path / "library.db")
    for i in range(3):
        (backups.folder(tmp_path / "library.db")).mkdir(exist_ok=True)
        (backups.folder(tmp_path / "library.db") / f"library-2026010{i}-000000.db").write_bytes(
            b"x"
        )
    backups.prune(tmp_path / "library.db", "7")
    assert len(backups.listing(tmp_path / "library.db")) == 3
    KEEP = backups.KEEP
    KEEP["2"] = 2
    backups.prune(tmp_path / "library.db", "2")
    assert [b["name"] for b in backups.listing(tmp_path / "library.db")] == [
        "library-20260102-000000.db",
        "library-20260101-000000.db",
    ]
    conn.close()


def test_storage_says_where_the_library_lives(tmp_path, backend):
    path = tmp_path / "library.db"
    conn = db.connect(path)
    api = TestClient(
        create_app(conn, "t", llm=backend.llm, worker_delay=60, db_path=path),
        headers={"Authorization": "Bearer t"},
    )
    with api:
        png = b"\x89PNG\r\n\x1a\n" + b"\0" * 64
        api.post("/media", content=png, headers={"content-type": "image/png"})
        got = api.get("/storage").json()
        places = {s["what"]: s for s in got["places"]}
    assert places["library"]["path"] == str(tmp_path.resolve()) and places["library"]["bytes"] > 0
    assert places["pictures"]["bytes"] == len(png)
    assert places["backups"]["bytes"] == 0 and 0 < got["free"] <= got["total"] and got["drive"]
    conn.close()


def test_backups_rotate_by_age_whatever_their_names(tmp_path):
    import os
    import time

    db_path = tmp_path / "library.db"
    folder = backups.folder(db_path)
    folder.mkdir()
    now = time.time()
    for name, age_days in [
        ("library-before-v10-from-v9.db", 10),
        ("library-20260101-000000.db", 1),
        ("library-20250101-000000.db", 5),
    ]:
        f = folder / name
        f.write_bytes(b"x")
        os.utime(f, (now - age_days * 86_400,) * 2)
    assert backups.listing(db_path)[0]["name"] == "library-20260101-000000.db"
    assert not backups.due(db_path, "weekly")  # judged by the 1-day-old dated one
    backups.prune(db_path, "7")
    assert len(backups.listing(db_path)) == 3
    backups.KEEP["2"] = 2
    try:
        backups.prune(db_path, "2")
    finally:
        del backups.KEEP["2"]
    assert [b["name"] for b in backups.listing(db_path)] == [
        "library-20260101-000000.db",
        "library-20250101-000000.db",
    ]
