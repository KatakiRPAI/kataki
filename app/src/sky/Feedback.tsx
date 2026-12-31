// Tell us something (L1–L4): feedback, a bug, or a suggestion, from any page. On Kataki online it
// is mailed to support; anywhere else it is a GitHub issue the person posts themselves.
import { useState, useSyncExternalStore } from 'react'
import { api, type RoleRow } from '../api'
import { K } from '../ds'
import { useLoad } from '../hooks'
import { account } from '../online/session'
import { Overlay } from '../overlay'
import { t } from '../strings'

type Kind = 'feedback' | 'bug' | 'suggestion'
let open: Kind | null = null
const subs = new Set<() => void>()
export const openFeedback = (kind: Kind) => { open = kind; subs.forEach((f) => f()) }
const close = () => { open = null; subs.forEach((f) => f()) }
const ISSUES = 'https://github.com/KatakiRPAI/kataki/issues/new'
const LONGEST = 7000 // what a browser and GitHub take in an address

export function Feedback() {
  const kind0 = useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => open)
  if (!kind0) return null
  return <Dialog key={kind0} first={kind0} />
}

function Dialog({ first }: { first: Kind }) {
  const [kind, setKind] = useState<Kind>(first)
  const [text, setText] = useState('')
  const [more, setMore] = useState('')
  const [email, setEmail] = useState(account()?.email ?? '')
  const [result, setResult] = useState<'copied' | 'cant' | 'sent' | 'opened' | 'pasted' | null>(null)
  const [why, setWhy] = useState('')
  const [busy, setBusy] = useState(false)
  // whether the site has a support address to mail this to (undefined: not known yet)
  const [mailed] = useLoad(() => (account() ? fetch('/api/providers').then((r) => r.json()).then((p: { feedback?: boolean }) => !!p.feedback).catch(() => true) : Promise.resolve(false)), [])
  const [health] = useLoad(() => api<{ version: string }>('/health'), [])
  const [roles] = useLoad(() => api<RoleRow[]>('/roles'), [])
  const [dropped, setDropped] = useState<string[]>([])
  const os = navigator.userAgent.includes('Windows') ? 'Windows' : navigator.userAgent.includes('Mac') ? 'macOS' : 'Linux'
  const rp = roles?.find((r) => r.role === 'rp')
  const facts = [
    ['version', t('fb.version', { v: health?.version ?? '?', os })],
    ['model', t('fb.model', { server: String(rp?.effective_provider_id ?? '—'), model: rp?.effective_model ?? '—' })],
  ].filter(([k]) => !dropped.includes(k))
  const kinds: [Kind, 'fb.feedback' | 'fb.bug' | 'fb.suggestion'][] = [['feedback', 'fb.feedback'], ['bug', 'fb.bug'], ['suggestion', 'fb.suggestion']]
  const report = () => [`${t(kinds.find(([k]) => k === kind)![1])}`, text, kind === 'bug' && more, mailed && email.trim() && `Reply to: ${email.trim()}`, ...(kind === 'bug' ? facts.map(([, v]) => v) : [])].filter(Boolean).join('\n\n')
  const copy = () => navigator.clipboard?.writeText(report()).then(() => setResult('copied'), () => setWhy(t('fb.noClipboard')))
  const send = async () => {
    setBusy(true)
    try {
      await api('/api/feedback', 'POST', { kind, report: report() })
      setResult('sent')
    } catch (e) {
      setWhy((e as Error).message)
      setResult('cant')
    }
    setBusy(false)
  }
  const issue = async () => {
    const title = text.trim().split('\n')[0].slice(0, 80)
    let url = `${ISSUES}?${new URLSearchParams({ title, body: report() })}`
    const long = url.length > LONGEST
    if (long) {
      try { await navigator.clipboard.writeText(report()) } catch { return setWhy(t('fb.noClipboard')) }
      url = `${ISSUES}?${new URLSearchParams({ title })}`
    }
    if (window.kataki) window.kataki.openIssue?.(url)
    else window.open(url, '_blank', 'noopener')
    setResult(long ? 'pasted' : 'opened')
  }
  if (result) {
    const said = { copied: ['fb.copied', 'fb.copiedBody'], sent: ['fb.gone', 'fb.goneBody'], opened: ['fb.opened', 'fb.openedBody'], pasted: ['fb.opened', 'fb.pastedBody'], cant: ['fb.cant', 'fb.cantBody'] } as const
    const [title, body] = said[result]
    return (
      <Overlay onClose={close}>
        <K.Dialog icon={result === 'cant' ? 'alert' : 'check'} tone={result === 'cant' ? 'warm' : undefined} size="sm" onClose={close}
          title={t(title)} description={result === 'cant' ? t(body, { why }) : t(body)}
          actions={result === 'cant' ? [<K.Button key="c" variant="ghost" onClick={copy}>{t('fb.copy')}</K.Button>, <K.Button key="p" variant="primary" onClick={() => { setWhy(''); setResult(null) }}>{t('fb.back')}</K.Button>]
            : [<K.Button key="d" variant="primary" onClick={close}>{t('fb.done')}</K.Button>]} />
      </Overlay>
    )
  }
  return (
    <Overlay onClose={close}>
      <K.Dialog icon="help" size="lg" title={t('fb.title')} description={t('fb.desc')} onClose={close}
        actions={[<K.Button key="c" variant="ghost" icon="link" onClick={copy} disabled={!text.trim()}>{t('fb.copy')}</K.Button>, mailed === false
          ? <K.Button key="s" variant="primary" iconEnd="link" disabled={!text.trim()} onClick={issue}>{t('fb.issue')}</K.Button>
          : <K.Button key="s" variant="primary" iconEnd="send" disabled={!text.trim() || !mailed} loading={busy} onClick={send}>{t('fb.send')}</K.Button>]}>
        <K.Segmented label={t('fb.kind')} options={kinds.map(([, l]) => t(l))} value={t(kinds.find(([k]) => k === kind)![1])} onChange={(v) => setKind(kinds.find(([, l]) => t(l) === v)?.[0] ?? 'feedback')} />
        {kind === 'feedback' && (
          <K.TextArea label={t('fb.mind')} required hint={t('fb.mindHint')} rows={4} value={text} onChange={setText} />
        )}
        {kind === 'bug' && (
          <>
            <K.TextField label={t('fb.happened')} required value={text} onChange={setText} />
            <K.TextArea label={t('fb.more')} rows={3} optional value={more} onChange={setMore} />
            <K.Field label={t('fb.sent')} hint={t('fb.sentBody')}>
              <K.Panel flush>
                {facts.map(([k, v]) => (
                  <div key={k} className="ch-row" style={{ padding: '8px 14px' }}><span style={{ flex: 1 }} className="t-body">{v}</span>
                    <K.Button size="sm" variant="ghost" onClick={() => setDropped((d) => [...d, k])}>{t('fb.remove')}</K.Button></div>
                ))}
              </K.Panel>
            </K.Field>
          </>
        )}
        {kind === 'suggestion' && <K.TextArea label={t('fb.wanted')} hint={t('fb.wantedHint')} rows={4} value={text} onChange={setText} />}
        {mailed && <K.TextField label={t('fb.email')} hint={t('fb.emailHint')} optional type="email" value={email} onChange={setEmail} />}
        {mailed === false ? <K.Callout>{t('fb.public')}</K.Callout> : <p className="t-meta" style={{ margin: 0 }}>{t('fb.note')}</p>}
        {why && <K.Callout tone="bad">{why}</K.Callout>}
      </K.Dialog>
    </Overlay>
  )
}
