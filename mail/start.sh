#!/bin/bash
# MAIL_DOMAIN: what the server calls itself, a name that leads to its own address.
set -euo pipefail
: "${MAIL_DOMAIN:?set KATAKI_MAIL_DOMAIN in .env.online}"
postconf -e \
  "myhostname=$MAIL_DOMAIN" \
  "mydestination=" \
  "mynetworks=127.0.0.0/8 10.0.0.0/8 172.16.0.0/12 192.168.0.0/16" \
  "smtpd_relay_restrictions=permit_mynetworks, reject" \
  "inet_interfaces=all" \
  "inet_protocols=ipv4" \
  "smtp_tls_security_level=may" \
  "smtp_tls_CAfile=/etc/ssl/certs/ca-certificates.crt" \
  "maximal_queue_lifetime=1d" \
  "bounce_queue_lifetime=0" \
  "message_size_limit=1000000" \
  "maillog_file=/dev/stdout"
postconf -F '*/*/chroot=n'
exec postfix start-fg
