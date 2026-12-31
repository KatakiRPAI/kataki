# Running Kataki online

For the setup in `compose.online.yaml`. Every command starts with
`docker compose -f compose.online.yaml --env-file .env.online`, written `dc` below.

## Backups

The `backup` service copies the database (accounts, balances, charges), every library and every
cloud snapshot, every hour. Copies are encrypted, and only what changed takes space. Hourly copies
are kept for a day and daily ones for 7 days (`KATAKI_BACKUP_DAYS`), so something deleted is gone
from the backups after that. When they pass 5 GB together (`KATAKI_BACKUP_MAX_MB`), the oldest are
deleted until they fit; the newest is never deleted. Once a day part of the copies is read back.

They are kept on the server itself. That covers a mistake, a bad update or a damaged library, not
the loss of the server. For that, use a storage bucket somewhere else.

1. On the server: set `KATAKI_BACKUP_DIR` to a folder, on another disk than Docker's if there is
   one. Or for a bucket: set `KATAKI_BACKUP_REPOSITORY` and its two keys, for that bucket only.
2. Set `KATAKI_BACKUP_PASSWORD`.
3. Keep `KATAKI_BACKUP_PASSWORD` and a copy of `.env.online` in a password manager. Without the
   password the backups cannot be opened.
4. `dc up -d --build backup`, then `dc logs backup`. It says `backup: done`.

`dc ps` shows `backup` as unhealthy when there has been no complete backup for three hours, or
when none is set up. Point the server's monitoring at that.

Before a deploy: `dc exec backup backup.sh once`.

## Restore

Try this once on another machine before launch, and again every few months.

1. `dc stop gateway engine backup`
2. `dc run --rm backup restore.sh list` and pick a snapshot id.
3. Everything: `dc run --rm backup restore.sh all <snapshot>`.
   One person's library: `dc run --rm backup restore.sh library <snapshot> <user id>`.
4. `dc start gateway engine backup`, sign in, and open a story.

What was there before is kept: the old database as `kataki-replaced-<time>`, the old files in a
`replaced-<time>` folder in the same volume. Delete them once the restore is checked.
