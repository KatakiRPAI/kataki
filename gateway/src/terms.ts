// The terms of the website: pages the owner writes and hosts, their version, and who accepted
// which one when. With no KATAKI_TERMS_VERSION there is nothing to accept.
import type { Pool } from 'pg'

export type Terms = { version: string; terms: string; privacy: string; content?: string; refunds?: string }

export function termsFrom(env: Record<string, string | undefined>): Terms | undefined {
  const version = env.KATAKI_TERMS_VERSION
  if (!version) return undefined
  const page = (name: string, needed: boolean): string | undefined => {
    const url = env[name]
    if (!url && !needed) return undefined
    if (!url || !/^https?:\/\//.test(url)) throw new Error(`KATAKI_TERMS_VERSION is set but ${name} is not the address of a page`)
    return url
  }
  return { version, terms: page('KATAKI_TERMS_URL', true)!, privacy: page('KATAKI_PRIVACY_URL', true)!, content: page('KATAKI_CONTENT_URL', false), refunds: page('KATAKI_REFUNDS_URL', false) }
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
