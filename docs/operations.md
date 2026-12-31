# Running Kataki online

For the setup in `compose.online.yaml`. Every command starts with
`docker compose -f compose.online.yaml --env-file .env.online`, written `dc` below.

## Backups

The `backup` service copies the database (accounts, balances, charges), every library and every
cloud snapshot, every hour. Copies are encrypted before they leave the machine. Hourly copies are
kept for a day and daily ones for 30 days, so something deleted is gone from the backups after 30
days. Once a day part of the copies is read back.

1. Make a storage bucket that is not on this machine, and an access key for that bucket only.
2. Fill in the four `KATAKI_BACKUP_` lines in `.env.online`.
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
