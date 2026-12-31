# Sends Kataki online's mail straight to people's mail servers, with a queue that tries again.
# It only sends, and only for the containers beside it: its port is never published.
# mail/README.md says how to set it up. Built from the repo root: docker build mail
FROM debian:13-slim
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends postfix ca-certificates && rm -rf /var/lib/apt/lists/*
COPY start.sh /usr/local/bin/
RUN chmod +x /usr/local/bin/start.sh
HEALTHCHECK --interval=1m --start-period=20s CMD bash -c '</dev/tcp/127.0.0.1/25'
CMD ["start.sh"]
