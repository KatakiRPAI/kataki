#!/bin/bash
# Put a backup back (docs/operations.md › Restore). With the gateway and the engine stopped:
#   restore.sh list                 what there is
#   restore.sh all <snapshot>       the database, every library and every cloud snapshot
#   restore.sh library <snapshot> <user id>     one person's library, nothing else
# What is replaced is moved aside, never deleted.
set -euo pipefail
OUT=/state/restore
aside="replaced-$(date +%Y%m%d-%H%M%S)"

case "${1:-}" in
  list) exec restic snapshots --host kataki ;;
  all)
    snapshot=${2:?which snapshot}
    rm -rf "$OUT"
    restic restore "$snapshot" --target "$OUT"
    test -s "$OUT/stage/kataki.dump" || { echo "restore: that backup has no database in it" >&2; exit 1; }
    psql -v ON_ERROR_STOP=1 -d postgres -c "ALTER DATABASE \"$PGDATABASE\" RENAME TO \"$PGDATABASE-$aside\"" -c "CREATE DATABASE \"$PGDATABASE\""
    pg_restore --exit-on-error --no-owner -d "$PGDATABASE" "$OUT/stage/kataki.dump"
    mkdir -p "/engine/$aside" "/cloud/$aside"
    if [ -d /engine/libraries ]; then mv /engine/libraries "/engine/$aside/"; fi
    cp -a "$OUT/stage/libraries" /engine/libraries
    find /cloud -mindepth 1 -maxdepth 1 -not -name 'replaced-*' -exec mv -t "/cloud/$aside" {} +
    if [ -d "$OUT/cloud" ]; then cp -a "$OUT/cloud/." /cloud/; fi
    ;;
  library)
    snapshot=${2:?which snapshot} user=${3:?which user id}
    [[ $user =~ ^[A-Za-z0-9_-]+$ ]] || { echo "restore: that is not a user id" >&2; exit 1; }
    rm -rf "$OUT"
    restic restore "$snapshot" --target "$OUT" --include "/stage/libraries/$user"
    test -s "$OUT/stage/libraries/$user/library.db" || { echo "restore: that backup has no library for $user" >&2; exit 1; }
    mkdir -p "/engine/$aside" /engine/libraries
    if [ -d "/engine/libraries/$user" ]; then mv "/engine/libraries/$user" "/engine/$aside/"; fi
    cp -a "$OUT/stage/libraries/$user" "/engine/libraries/$user"
    ;;
  *) sed -n '2,7p' "$0" >&2; exit 2 ;;
esac
rm -rf "$OUT"
echo "restore: done. What was there before is kept as $aside."
