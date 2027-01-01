// The composer on a phone: one row that grows with the line. What the wide one shows as buttons
// sits behind the plus; the round button sends, continues the story when there is nothing to
// send, or stops a reply. Enter starts a new line; the button sends.
import { useRef, type ReactNode } from 'react'
import { K } from '../ds'
import { openMenu, type MenuItem } from '../overlay'
import { isTouch } from '../phone'
import { t } from '../strings'

type Answerer = { id: string; label: string; icon?: 'users' | 'quill'; who?: string; src?: string }

export default function PhoneComposer(p: {
  value: string; onChange: (v: string) => void; onSend: (v: string) => void; onKey: (e: globalThis.KeyboardEvent) => boolean; placeholder: string
  streaming: boolean; onStop: () => void; onContinue: () => void; onPassTime: () => void
  advanced: boolean; onAdvanced: (v: boolean) => void
  mode: string; auto: boolean; detected: string; onMode: (at: Element) => void
  reads: string; mirror: ReactNode; queued?: string; hearing: { who?: string; src?: string; name: string }[]; hearingText: string; away?: string
  jump?: () => void // the newest line is out of sight
  tokens?: string; answers: Answerer[]; answer: string; onAnswer: (id: string) => void
}) {
  const mirror = useRef<HTMLDivElement>(null)
  const has = !!p.value.trim()
  const how = p.auto ? (p.detected === 'Say' ? '' : p.detected) : p.mode // plain speech needs no label
  const more = (): MenuItem[] => [
    { label: t('mode.label'), meta: p.mode, icon: 'chat', onSelect: () => p.onMode(document.body) },
    { label: t('pcomp.continue'), detail: t('pcomp.continueSub'), icon: 'ff', disabled: p.streaming, onSelect: p.onContinue },
    { label: t('sm.pass'), detail: t('sm.passDetail'), icon: 'clock', disabled: p.streaming, onSelect: p.onPassTime },
    { label: t('pcomp.who'), detail: t('pcomp.whoSub'), icon: 'ear', checked: p.advanced, onSelect: () => p.onAdvanced(!p.advanced) },
  ]
  const act = p.streaming && !has ? 'stop' : has ? 'send' : 'continue'
  const go = () => (act === 'stop' ? p.onStop() : act === 'send' ? p.onSend(p.value) : p.onContinue())
  return (
    <div className="pcomp">
      {p.jump && <button type="button" className="k-scenechip pcomp__jump" onClick={p.jump}><K.Icon name="down" size={14} />{t('scene.jump')}</button>}
      {p.advanced && (
        <div className="pcomp__who">
          <span className="pcomp__hear"><K.AvatarStack people={p.hearing} size={22} max={4} /><span>{[p.hearingText, p.away].filter(Boolean).join(' · ')}</span></span>
          <div className="chips" data-hscroll role="group" aria-label={t('pcomp.answers')}>
            {p.answers.map((a) => <K.Chip key={a.id} icon={a.icon} who={a.who} src={a.src} pressed={a.id === p.answer} onPress={() => p.onAnswer(a.id)}>{a.label}</K.Chip>)}
          </div>
        </div>
      )}
      {(how || p.queued) && (
        <div className="pcomp__state">
          {how && (
            <button type="button" className="pcomp__mode" aria-haspopup="menu" aria-label={`${t('mode.label')}: ${how}`} onClick={(e) => p.onMode(e.currentTarget)}>
              {how}<K.Icon name="down" size={13} />
            </button>
          )}
          {p.queued && <span>{p.queued}</span>}
        </div>
      )}
      <div className="pcomp__row">
        <button type="button" className="pcomp__btn" aria-label={t('pcomp.more')} aria-haspopup="menu" onClick={(e) => openMenu(e.currentTarget, more(), undefined, { footer: p.tokens })}><K.Icon name="plus" size={22} /></button>
        <label className={`pcomp__field k-composer__field has-mirror k-composer__field--${p.reads}`}>
          <span className="k-sr">{t('pcomp.line')}</span>
          <textarea rows={1} value={p.value} placeholder={p.placeholder} enterKeyHint={isTouch() ? 'enter' : 'send'} autoCapitalize="sentences"
            onChange={(e) => p.onChange(e.target.value)}
            onScroll={(e) => { if (mirror.current) mirror.current.scrollTop = e.currentTarget.scrollTop }}
            onKeyDown={(e) => {
              if (p.onKey(e as unknown as globalThis.KeyboardEvent)) return
              if (e.key === 'Escape' && p.streaming) { e.preventDefault(); p.onStop() }
              else if (e.key === 'Enter' && !e.nativeEvent.isComposing && (isTouch() ? e.ctrlKey || e.metaKey : !e.shiftKey)) { e.preventDefault(); if (has) p.onSend(p.value) }
            }} />
          <div className="k-composer__mirror" aria-hidden="true" ref={mirror}>{p.mirror}{'​'}</div>
        </label>
        <button type="button" className={`pcomp__btn pcomp__go pcomp__go--${act}`} aria-label={t(`pcomp.${act}`)}
          onPointerDown={(e) => e.preventDefault()} // the keyboard stays up between lines
          onClick={go}><K.Icon name={act === 'stop' ? 'stop' : act === 'send' ? 'send' : 'ff'} size={20} /></button>
      </div>
    </div>
  )
}
