# Copies of everything people have on Kataki online: accounts and balances (Postgres), libraries
# and cloud snapshots. Encrypted before they leave this machine. docs/operations.md says how to
# set it up and how to restore. Built from the repo root: docker build backup
FROM postgres:17
RUN apt-get update && apt-get install -y --no-install-recommends restic sqlite3 ca-certificates && rm -rf /var/lib/apt/lists/*
COPY backup.sh restore.sh /usr/local/bin/
RUN chmod +x /usr/local/bin/backup.sh /usr/local/bin/restore.sh
# unhealthy: no good backup in the last three hours, or none can be made
HEALTHCHECK --interval=5m --start-period=10m CMD test -n "$(find /state/ok -mmin -180 2>/dev/null)"
ENTRYPOINT []
CMD ["backup.sh"]
