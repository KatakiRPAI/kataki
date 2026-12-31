"""Backups (K12): full copies of the library beside it, in `backups/`, made in the background.

A restore can't swap the file under an open connection, so it is asked for now and done at the
next start, before the library opens; what was there is backed up first, so it can be undone.
"""

import json
import logging
import shutil
import sqlite3
import time
from datetime import datetime
from pathlib import Path

KEEP = {"7": 7, "30": 30, "all": None}
EVERY = {"daily": 86_400, "weekly": 7 * 86_400}
PENDING = "restore-pending"


def folder(db_path: Path) -> Path:
    return db_path.parent / "backups"


def make(conn: sqlite3.Connection, db_path: Path, keep: str = "7") -> dict:
    """Copy the library as it is now (SQLite's own backup, so a write in progress is safe)."""
    folder(db_path).mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    target = folder(db_path) / f"library-{stamp}.db"
    dest = sqlite3.connect(target)
    try:
        conn.backup(dest)
    finally:
        dest.close()
    prune(db_path, keep)
    return describe(target)


def describe(p: Path) -> dict:
    st = p.stat()
    return {
        "name": p.name,
        "bytes": st.st_size,
        "at": datetime.fromtimestamp(st.st_mtime).isoformat(timespec="seconds"),
    }


def _newest_first(db_path: Path) -> list[Path]:
    """By age, not name: `library-before-v10-from-v9.db` sorts above every dated name."""

    def age(p: Path) -> tuple[float, str]:
        return (p.stat().st_mtime, p.name)  # the name only breaks ties

    return sorted(folder(db_path).glob("library-*.db"), key=age, reverse=True)


def listing(db_path: Path) -> list[dict]:
    """Newest first."""
    if not folder(db_path).exists():
        return []
    return [describe(p) for p in _newest_first(db_path)]


def prune(db_path: Path, keep: str) -> None:
    limit = KEEP.get(keep, 7)
    if limit is None:
        return
    for p in _newest_first(db_path)[limit:]:
        for f in (p, *_beside(p)):
            f.unlink(missing_ok=True)


def due(db_path: Path, every: str) -> bool:
    """Whether the automatic backup should run now."""
    if every not in EVERY:
        return False
    newest = listing(db_path)
    return (
        not newest
        or time.time() - (folder(db_path) / newest[0]["name"]).stat().st_mtime > EVERY[every]
    )


def request_restore(db_path: Path, name: str) -> None:
    source = folder(db_path) / name
    if source.parent != folder(db_path) or not source.is_file():
        raise FileNotFoundError(name)
    (db_path.parent / PENDING).write_text(json.dumps({"name": name}))


def _beside(p: Path) -> list[Path]:
    """The two files SQLite may keep next to a library; the first holds its newest changes."""
    return [p.with_name(p.name + "-wal"), p.with_name(p.name + "-shm")]


def _copy(source: Path, target: Path) -> None:
    """A whole copy, with what is still only in `-wal`: after a crash that is the newest work."""
    src = sqlite3.connect(source)
    try:
        dest = sqlite3.connect(target)
        try:
            src.backup(dest)
        finally:
            dest.close()
    finally:
        src.close()


def damaged(db_path: Path) -> bool:
    """Whether the library's file can no longer be read as one. No file yet is a new library; an
    empty one beside backups is a library that was lost."""
    if not db_path.exists():
        return False
    if db_path.stat().st_size == 0:
        return bool(listing(db_path))
    try:
        conn = sqlite3.connect(db_path)
        try:
            return conn.execute("PRAGMA quick_check(1)").fetchone()[0] != "ok"
        finally:
            conn.close()
    except sqlite3.DatabaseError as e:
        # only a broken file: a busy or unreadable one is another trouble, with its own error
        return (e.sqlite_errorcode & 0xFF) in (sqlite3.SQLITE_CORRUPT, sqlite3.SQLITE_NOTADB)


def apply_pending(db_path: Path) -> bool:
    """At start, before the library opens: finish a restore that was asked for. The library is
    replaced only once it is copied and the backup has been read in full; if either fails, it
    stays as it was."""
    marker = db_path.parent / PENDING
    if not marker.exists():
        return False
    fresh = db_path.with_name(db_path.name + ".restoring")
    try:
        name = json.loads(marker.read_text())["name"]
        source = folder(db_path) / name
        if not source.is_file():
            raise FileNotFoundError(name)
        fresh.unlink(missing_ok=True)
        _copy(source, fresh)
        check = sqlite3.connect(fresh)
        try:
            if check.execute("PRAGMA quick_check").fetchone()[0] != "ok":
                raise sqlite3.DatabaseError(f"{name} is damaged")
        finally:
            check.close()
        if db_path.exists():  # what was there is kept, so restoring can be undone
            stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
            kept = folder(db_path) / f"library-{stamp}-before-restore.db"
            try:
                _copy(db_path, kept)
            except sqlite3.DatabaseError:  # too damaged to read: keep its files as they are
                kept.unlink(missing_ok=True)
                kept = kept.with_name(f"library-{stamp}-damaged.db")
                shutil.copy2(db_path, kept)
                for p, k in zip(_beside(db_path), _beside(kept), strict=True):
                    if p.exists():
                        shutil.copy2(p, k)
        for extra in _beside(db_path):
            extra.unlink(missing_ok=True)
        fresh.replace(db_path)
    except (OSError, ValueError, KeyError, sqlite3.Error) as e:
        logging.getLogger(__name__).error("the restore did not happen: %s", e)
        fresh.unlink(missing_ok=True)
        marker.unlink(missing_ok=True)
        return False
    marker.unlink()
    return True
