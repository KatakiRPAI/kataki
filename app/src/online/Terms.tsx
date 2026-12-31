// The terms, before the app opens: once for a new account, however it was made, and again when
// they change. Someone who does not accept can still take their library and delete the account.
import { useState } from 'react'
import { api, download } from '../api'
import { K } from '../ds'
import { Delete } from '../sky/settings/Leaving'
import { t } from '../strings'
import { signOut } from './session'

export type Legal = { version: string; terms: string; privacy: string; content?: string; refunds?: string }

/** The pages themselves, each in its own tab. */
export function LegalLinks({ legal }: { legal: Legal }) {
  const pages = [['lg.terms', legal.terms], ['lg.privacy', legal.privacy], ['lg.content', legal.content], ['lg.refunds', legal.refunds]] as const
  return (
    <nav className="si__legal t-meta" aria-label={t('lg.pages')}>
      {pages.map(([label, url]) => url && <a key={label} href={url} target="_blank" rel="noreferrer">{t(label)}</a>)}
    </nav>
  )
}

export default function Terms({ legal }: { legal: Legal }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [leaving, setLeaving] = useState(false)
  const accept = async () => {
    setBusy(true)
    try {
      await api('/api/account/terms', 'POST', { version: legal.version })
      location.reload()
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }
  const take = () => download('/export/library').catch((e: Error) => setError(e.message))
  return (
    <div data-theme="night" className="si">
      <div className="si__sky"><K.Sky /></div>
      <main className="card si__card" aria-label={t('lg.title')}>
        <span className="ab-mark">K</span>
        <h1 className="si__title">{t('lg.title')}</h1>
        <p className="t-body">{t('lg.body')}</p>
        <LegalLinks legal={legal} />
        {error && <K.Callout tone="bad">{error}</K.Callout>}
        <K.Button variant="primary" full loading={busy} onClick={accept}>{t('lg.accept')}</K.Button>
        <K.Button variant="ghost" full onClick={signOut}>{t('ac.signOut')}</K.Button>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <K.Button size="sm" variant="link" onClick={take}>{t('lv.library')}</K.Button>
          <K.Button size="sm" variant="link" onClick={() => setLeaving(true)}>{t('lv.deleteBtn')}</K.Button>
        </div>
      </main>
      {leaving && <Delete onClose={() => setLeaving(false)} />}
    </div>
  )
}
