// The terms of the website: its own pages (pages.ts) or ones hosted elsewhere, their version, and
// who accepted which one when. With no KATAKI_TERMS_VERSION there is nothing to accept.
import type { Pool } from 'pg'
import { legalPages } from './pages.ts'

export type Terms = { version: string; terms: string; privacy: string; content?: string; refunds?: string }

type Env = Record<string, string | undefined>

/** The website's own pages are used when no other address is given for them. */
const ownPages = (env: Env) => !!env.KATAKI_TERMS_VERSION && !env.KATAKI_TERMS_URL && !env.KATAKI_PRIVACY_URL

/** The website's own pages, by path. They name who runs it, so they need to be told. */
export function pagesFrom(env: Env, models: string[], social: string[]): Record<string, string> | undefined {
  if (!ownPages(env)) return undefined
  const need = (name: string): string => {
    const v = env[name]
    if (!v) throw new Error(`KATAKI_TERMS_VERSION is set, and the terms and privacy pages need ${name}`)
    return v
  }
  return legalPages({
    version: env.KATAKI_TERMS_VERSION!, operator: need('KATAKI_OPERATOR'), contact: need('KATAKI_SUPPORT_EMAIL'), place: need('KATAKI_HOSTING'),
    backupDays: Number(env.KATAKI_BACKUP_DAYS || 7), models, social, resend: !!env.RESEND_API_KEY, pwned: env.KATAKI_PWNED !== '0',
  })
}

export function termsFrom(env: Env, origin = ''): Terms | undefined {
  const version = env.KATAKI_TERMS_VERSION
  if (!version) return undefined
  const page = (name: string, needed: boolean): string | undefined => {
    const url = env[name]
    if (!url && !needed) return undefined
    if (!url || !/^https?:\/\//.test(url)) throw new Error(`KATAKI_TERMS_VERSION is set but ${name} is not the address of a page`)
    return url
  }
  const more = { content: page('KATAKI_CONTENT_URL', false), refunds: page('KATAKI_REFUNDS_URL', false) }
  if (ownPages(env)) return { version, terms: `${origin}/terms`, privacy: `${origin}/privacy`, ...more }
  return { version, terms: page('KATAKI_TERMS_URL', true)!, privacy: page('KATAKI_PRIVACY_URL', true)!, ...more }
}

export async function accepted(pool: Pool, user: string, version: string): Promise<boolean> {
  return (await pool.query('SELECT 1 FROM terms_accepted WHERE user_id = $1 AND version = $2', [user, version])).rowCount === 1
}

/** Accept a version: only the one in force, which is what the page showed. */
export async function accept(pool: Pool, user: string, terms: Terms, version: unknown): Promise<boolean> {
  if (version !== terms.version) return false
  await pool.query('INSERT INTO terms_accepted(user_id, version) VALUES($1, $2) ON CONFLICT DO NOTHING', [user, terms.version])
  return true
}
