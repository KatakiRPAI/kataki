// Mail (docs/specs/2026-10-02-kataki-online.md §2): the one way the gateway sends anything.
// Printed in development; sent through Resend's HTTP API once RESEND_API_KEY is set, or by our own
// mail server (mail/README.md) with KATAKI_SMTP
// (docs/decisions.md: another provider is another `send` here, nothing else changes).
import { readFileSync } from 'node:fs'
import { createTransport } from 'nodemailer'
import type { Send } from './auth.ts'

export const printed: Send = (to, subject, text) => console.log(`\n--- mail to ${to}: ${subject}\n${text}\n---`)

/** Through the mail server beside this one, which queues it and tries again. Signed here, so the
 *  key stays with the gateway and the mail server only passes it on. */
function own(env: Record<string, string | undefined>, server: string): Send {
  const from = env.KATAKI_MAIL_FROM
  const domain = env.KATAKI_MAIL_DOMAIN
  if (!from || !domain) throw new Error('KATAKI_SMTP is set but KATAKI_MAIL_FROM (e.g. "Kataki <hello@your-domain>") or KATAKI_MAIL_DOMAIN is not')
  if (!from.replace(/>\s*$/, '').endsWith(`@${domain}`)) throw new Error('KATAKI_MAIL_FROM is not an address at KATAKI_MAIL_DOMAIN')
  const [host, port] = server.split(':')
  const post = createTransport({
    host, port: Number(port ?? 25), secure: false, ignoreTLS: true, name: domain, // the next container, on a network of their own
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 10_000,
    dkim: { domainName: domain, keySelector: 'kataki', privateKey: readFileSync(env.KATAKI_DKIM_KEY ?? '/dkim.pem', 'utf8') },
  })
  return async (to, subject, text) => {
    try {
      // `address` as it is: a name typed by someone is never read as a list of people to write to
      await post.sendMail({ from, to: { name: '', address: to }, replyTo: env.KATAKI_SUPPORT_EMAIL || undefined, subject, text, disableFileAccess: true, disableUrlAccess: true })
      return true
    } catch (e) {
      console.error('gateway: a mail was not sent:', (e as { code?: string }).code ?? 'unknown') // never the message: it can hold the address
      return false
    }
  }
}

export function mailer(env: Record<string, string | undefined>, post: typeof fetch = fetch): Send {
  const key = env.RESEND_API_KEY
  if (!key) return env.KATAKI_SMTP ? own(env, env.KATAKI_SMTP) : printed
  const from = env.KATAKI_MAIL_FROM
  if (!from) throw new Error('RESEND_API_KEY is set but KATAKI_MAIL_FROM (e.g. "Kataki <hello@your-domain>") is not')
  return async (to, subject, text) => {
    // a mail that fails is logged by its status only: never its address or what it said
    try {
      const r = await post('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to: [to], subject, text }),
        signal: AbortSignal.timeout(10_000),
      })
      if (!r.ok) console.error(`gateway: a mail was not sent (${r.status})`)
      return r.ok
    } catch (e) {
      console.error('gateway: a mail was not sent:', e instanceof Error ? e.name : e)
      return false
    }
  }
}
