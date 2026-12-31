#!/bin/bash
# Every hour: dump the database, copy each library as SQLite itself copies one (whole, while it is
# in use), and send what changed to RESTIC_REPOSITORY. `backup.sh once` makes one and stops.
set -uo pipefail
STAGE=/stage
STATE=/state
LIBRARIES=/engine/libraries

one() (
  flock 9 # the hourly run and one asked for by hand take turns
  rm -rf "$STAGE" && mkdir -p "$STAGE/libraries" || exit 1
  local ok=0 lib to
  pg_dump --format=custom --file="$STAGE/kataki.dump" || { echo "backup: the database was not dumped" >&2; ok=1; rm -f "$STAGE/kataki.dump"; }
  # the library first, then its pictures: one added in between is an extra file, not a missing one
  while IFS= read -r -d '' lib; do
    to="$STAGE/libraries/${lib#"$LIBRARIES"/}"
    mkdir -p "$(dirname "$to")"
    sqlite3 -cmd '.timeout 30000' "$lib" ".backup '$to'" || { echo "backup: a library was not copied: $lib" >&2; ok=1; }
    tar -C "$(dirname "$lib")" --exclude='./library.db*' --exclude='./library.lock' --exclude='./backups' -cf - . | tar -C "$(dirname "$to")" -xf - || ok=1
  done < <(find "$LIBRARIES" -name library.db -not -path '*/backups/*' -print0)
  restic backup --quiet --host kataki --tag hourly --exclude '/cloud/replaced-*' "$STAGE" /cloud || exit 1
  restic forget --quiet --host kataki --tag hourly --group-by host,tags --keep-hourly 24 --keep-daily 30 || ok=1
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
restic cat config >/dev/null 2>&1 || restic init || { echo "backup: the repository cannot be opened" >&2; [ "${1:-}" = once ] && exit 1; }
while :; do
  if one; then touch "$STATE/ok"; echo "backup: done $(date -Is)"; else echo "backup: FAILED $(date -Is)" >&2; [ "${1:-}" = once ] && exit 1; fi
  [ "${1:-}" = once ] && exit 0
  sleep 3600 & wait $!
done
