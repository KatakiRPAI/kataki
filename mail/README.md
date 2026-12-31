# The website's own mail

Kataki online sends a few emails: confirm an address, reset a password, notices about the account,
and feedback to the person who runs it. This sends them from the server itself, with no mail
company. It is a stopgap: a new server has no reputation, so some mail lands in spam. `RESEND_API_KEY`
replaces it at any time.

It only sends. Mail to the site's domain is not received, so `KATAKI_SUPPORT_EMAIL` is an address
you read elsewhere, and replies go there.

1. The server must be able to reach port 25 outside, and the domain's A record must be the server.
2. Make the signing key, once, on the server:
   `openssl genrsa -out online/dkim.pem 2048 && chown 1000 online/dkim.pem && chmod 400 online/dkim.pem`
   Its public half: `openssl rsa -in online/dkim.pem -pubout -outform der 2>/dev/null | openssl base64 -A`
3. In `.env.online`: `KATAKI_SMTP=mail:25`, `KATAKI_MAIL_DOMAIN`, `KATAKI_MAIL_FROM`,
   `KATAKI_DKIM_FILE=./online/dkim.pem` and `COMPOSE_PROFILES=mail`.
4. DNS, for the domain in `KATAKI_MAIL_DOMAIN`:

   | Type | Name | Value |
   |---|---|---|
   | TXT | the domain | `v=spf1 ip4:<the server> -all` |
   | TXT | `kataki._domainkey.` + the domain | `v=DKIM1; k=rsa; p=<the public half>` |
   | TXT | `_dmarc.` + the domain | `v=DMARC1; p=quarantine` |

5. `up -d --build`, then sign up with an address of your own.

Not arriving? `logs mail` has a line per email with the other side's answer. Those lines hold
addresses, so the log is kept small and overwritten.
