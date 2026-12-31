#!/bin/bash
# The website's backups, for real: make one, lose everything, put it back. Needs Docker; run from
# the repo root: bash backup/test.sh. Everything it makes is named kataki-backup-test-* and goes at the end.
set -euo pipefail
export MSYS_NO_PATHCONV=1
N=kataki-backup-test
clean() { docker rm -f $N-pg >/dev/null 2>&1 || true; docker volume rm $N-engine $N-cloud $N-state $N-repo >/dev/null 2>&1 || true; docker network rm $N >/dev/null 2>&1 || true; }
trap clean EXIT
clean
docker build -q -t $N backup >/dev/null
docker network create $N >/dev/null
docker run -d --name $N-pg --network $N -e POSTGRES_DB=kataki -e POSTGRES_PASSWORD=pw postgres:17 >/dev/null
run() {
  docker run --rm -i --hostname kataki-backup --network $N -e PGHOST=$N-pg -e PGUSER=postgres -e PGPASSWORD=pw -e PGDATABASE=kataki \
    -e RESTIC_REPOSITORY=/repo -e RESTIC_PASSWORD="${PASSWORD-secret}" -e KATAKI_BACKUP_MAX_MB="${MAX_MB-5000}" \
    -v $N-engine:/engine -v $N-cloud:/cloud -v $N-state:/state -v $N-repo:/repo $N "$@"
}
is() { [ "$2" = "$3" ] || { echo "FAIL: $1: wanted '$3', got '$2'" >&2; exit 1; }; echo "ok: $1"; }
fails() { local what=$1; shift; if "$@" >/dev/null 2>&1; then echo "FAIL: $what" >&2; exit 1; fi; echo "ok: $what"; }
for _ in $(seq 30); do run pg_isready -q 2>/dev/null && run psql -qtc 'SELECT 1' >/dev/null 2>&1 && break; sleep 1; done

run bash -s <<'IN'
set -e
psql -qc "CREATE TABLE credit(who text, micros bigint); INSERT INTO credit VALUES('ann', 5000000)"
for who in ann ben; do
  mkdir -p /engine/libraries/$who/blobs /engine/libraries/$who/backups /cloud/$who
  sqlite3 /engine/libraries/$who/library.db "PRAGMA journal_mode=WAL; CREATE TABLE t(x); INSERT INTO t VALUES('$who one')" >/dev/null
  echo picture > /engine/libraries/$who/blobs/p.png
  echo old > /engine/libraries/$who/backups/library.db
  echo snap > /cloud/$who/1.kataki
done
IN

# a library in use, with a change that is still only in its -wal, is copied whole
docker run -d --rm --name $N-user -v $N-engine:/engine $N bash -c "(echo \"PRAGMA wal_autocheckpoint=0; INSERT INTO t VALUES('ann two');\"; sleep 300) | sqlite3 /engine/libraries/ann/library.db" >/dev/null
sleep 2
run backup.sh once
docker rm -f $N-user >/dev/null 2>&1 || true

PASSWORD='' fails 'without a password it fails' run backup.sh once
PASSWORD=wrong fails 'a wrong password opens nothing' run restore.sh list

# one person's library, the other untouched
run bash -c "sqlite3 /engine/libraries/ann/library.db 'DELETE FROM t'; sqlite3 /engine/libraries/ben/library.db \"INSERT INTO t VALUES('ben later')\""
run restore.sh library latest ann
is "ann's library is back, with the change from the -wal" "$(run sqlite3 /engine/libraries/ann/library.db 'SELECT group_concat(x) FROM t')" "ann one,ann two"
is "ben's is untouched" "$(run sqlite3 /engine/libraries/ben/library.db 'SELECT group_concat(x) FROM t')" "ben one,ben later"

# everything gone
run bash -c "psql -qc 'DROP TABLE credit'; rm -rf /engine/libraries /cloud/ann"
run restore.sh all latest
is "balances are back" "$(run psql -qAtc 'SELECT micros FROM credit')" "5000000"
is "libraries are back" "$(run sqlite3 /engine/libraries/ben/library.db 'SELECT x FROM t')" "ben one"
is "pictures are back" "$(run cat /engine/libraries/ann/blobs/p.png)" "picture"
is "cloud snapshots are back" "$(run cat /cloud/ann/1.kataki)" "snap"
is "what was there is kept" "$(run bash -c 'ls -d /cloud/replaced-*/ben | wc -l')" "1"

# a damaged library does not stop the others, and the run says it was not complete
run bash -c "head -c 9000 /dev/urandom > /engine/libraries/ann/library.db; rm -f /engine/libraries/ann/library.db-*; sqlite3 /engine/libraries/ben/library.db \"INSERT INTO t VALUES('ben new')\""
fails 'a damaged library makes the run fail' run backup.sh once
run restore.sh library latest ben
is "the others were still copied" "$(run sqlite3 /engine/libraries/ben/library.db 'SELECT group_concat(x) FROM t')" "ben one,ben new"

# a run that was killed leaves its lock behind; the next one still works
run bash -c "sleep 20 | restic backup --quiet --stdin & sleep 4; pkill -9 -x restic; true" >/dev/null 2>&1 || true
is "a killed run leaves a lock" "$(run bash -c 'restic list locks --no-lock --quiet | wc -l')" "1"
run bash -c "rm -f /engine/libraries/ann/library.db*"
run backup.sh once
is "the next run is not stopped by it" "$(run bash -c 'restic list locks --no-lock --quiet | wc -l')" "0"

# over the limit the oldest copies go, the newest stays and still opens
run bash -c "rm -f /engine/libraries/ann/library.db*; sqlite3 /engine/libraries/ann/library.db \"CREATE TABLE t(x); INSERT INTO t VALUES('ann new')\""
for hour in 01 02 03; do run bash -c "head -c 4000000 /dev/urandom > /tmp/old && restic backup --quiet --host kataki --tag hourly --time '2026-01-01 $hour:00:00' /tmp/old"; done
run bash -c "head -c 4000000 /dev/urandom > /engine/libraries/ann/blobs/p.png"
MAX_MB=10 run backup.sh once
is "it fits the limit" "$(run bash -c 'test $(du -sb /repo | cut -f1) -le 10000000 && echo yes')" "yes"
is "and still holds an older copy" "$(run bash -c 'restic snapshots --quiet --json | grep -o short_id | wc -l')" "2"
run bash -c "rm -rf /engine/libraries/ann"
run restore.sh library latest ann
is "the newest copy is whole" "$(run bash -c 'stat -c %s /engine/libraries/ann/blobs/p.png; sqlite3 /engine/libraries/ann/library.db "SELECT x FROM t"' | paste -sd,)" "4000000,ann new"
MAX_MB=1 fails 'the newest alone over the limit is reported' run backup.sh once
is "and it is still there" "$(run bash -c 'restic snapshots --quiet --json | grep -o short_id | wc -l')" "1"
echo "backups: ok"
