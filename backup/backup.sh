#!/bin/bash
# Every hour: dump the database, copy each library as SQLite itself copies one (whole, while it is
# in use), and send what changed to RESTIC_REPOSITORY. `backup.sh once` makes one and stops.
set -uo pipefail
STAGE=/stage
STATE=/state
LIBRARIES=/engine/libraries
DAYS=${KATAKI_BACKUP_DAYS:-7}
MAX_MB=${KATAKI_BACKUP_MAX_MB:-5000}

# what is on disk where that can be seen, else what the copies hold
size() {
  if [ -d "$RESTIC_REPOSITORY" ]; then du -sb "$RESTIC_REPOSITORY" | cut -f1; return; fi
  restic stats --quiet --json --mode raw-data | sed -E 's/.*"total_size":([0-9]+).*/\1/'
}
over() { local bytes; bytes=$(size) && [ "$bytes" -gt $((MAX_MB * 1000000)) ]; }
# Over the limit, the oldest goes first, until it fits. The newest always stays, and the run says
# so when that one alone is too big.
fit() {
  local ids
  over || return 0
  restic prune --quiet --max-unused 0 || return 1 # first what no copy needs any more
  while over; do
    mapfile -t ids < <(restic snapshots --quiet --json --host kataki | grep -oE '"time":"[^"]+"|"short_id":"[^"]+"' | cut -d'"' -f4 | paste - - | sort | cut -f2)
    [ "${#ids[@]}" -gt 1 ] || { echo "backup: the newest copy alone is over KATAKI_BACKUP_MAX_MB ($MAX_MB)" >&2; return 1; }
    echo "backup: over $MAX_MB MB, removing the oldest of ${#ids[@]} copies"
    restic forget --quiet --prune --max-unused 0 "${ids[0]}" || return 1
  done
}

one() (
  flock 9 # the hourly run and one asked for by hand take turns
  rm -rf "$STAGE" && mkdir -p "$STAGE/libraries" || exit 1
  local ok=0 lib to
  restic unlock --quiet # a run that was killed leaves its lock; only locks nobody holds any more are removed
  pg_dump --format=custom --compress=0 --file="$STAGE/kataki.dump" || { echo "backup: the database was not dumped" >&2; ok=1; rm -f "$STAGE/kataki.dump"; }
  # the library first, then its pictures: one added in between is an extra file, not a missing one
  while IFS= read -r -d '' lib; do
    to="$STAGE/libraries/${lib#"$LIBRARIES"/}"
    mkdir -p "$(dirname "$to")"
    sqlite3 -cmd '.timeout 30000' "$lib" ".backup '$to'" || { echo "backup: a library was not copied: $lib" >&2; ok=1; }
    tar -C "$(dirname "$lib")" --exclude='./library.db*' --exclude='./library.lock' --exclude='./backups' -cf - . | tar -C "$(dirname "$to")" -xf - || ok=1
  done < <(find "$LIBRARIES" -name library.db -not -path '*/backups/*' -print0)
  restic backup --quiet --host kataki --tag hourly --exclude '/cloud/replaced-*' "$STAGE" /cloud || exit 1
  restic forget --quiet --host kataki --tag hourly --group-by host,tags --keep-hourly 24 --keep-daily "$DAYS" || ok=1
  fit || ok=1
  # once a day: free what nothing needs any more, and read a part back to know it can be read
  if [ -z "$(find "$STATE/checked" -mmin -1380 2>/dev/null)" ]; then
    restic prune --quiet && restic check --quiet --read-data-subset=5% && touch "$STATE/checked" || { echo "backup: the repository did not pass its check" >&2; ok=1; }
  fi
  rm -rf "$STAGE"
  exit $ok
) 9>"$STATE/lock"

mkdir -p "$STATE"
if [ -z "${RESTIC_REPOSITORY:-}" ] || [ -z "${RESTIC_PASSWORD:-}" ]; then
  echo "backup: NOTHING IS BACKED UP. Set KATAKI_BACKUP_REPOSITORY and KATAKI_BACKUP_PASSWORD in .env.online (docs/operations.md)." >&2
  [ "${1:-}" = once ] && exit 1
  exec sleep infinity # stays up, unhealthy, so it is seen
fi
restic cat config --no-lock >/dev/null 2>&1 || restic init || { echo "backup: the repository cannot be opened" >&2; [ "${1:-}" = once ] && exit 1; }
while :; do
  if one; then touch "$STATE/ok"; echo "backup: done $(date -Is)"; else echo "backup: FAILED $(date -Is)" >&2; [ "${1:-}" = once ] && exit 1; fi
  [ "${1:-}" = once ] && exit 0
  sleep 3600 & wait $!
done
