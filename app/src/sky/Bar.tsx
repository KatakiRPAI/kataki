// The phone's frame (phone.css): one bar at the top of every Sky page and five tabs at the
// bottom. Wider screens keep the rail and the top bar of the handoff.
import { useEffect, useRef, type MouseEvent, type ReactNode } from 'react'
import { useLocation, useNavigate, useNavigationType } from 'react-router'
import { K } from '../ds'
import type { IconName } from '../ds/kataki'
import { face, useLibrary } from '../hooks'
import { openMenu, type MenuItem } from '../overlay'
import { usePhone } from '../phone'
import { usePrefs } from '../prefs'
import { t } from '../strings'
import { openPalette, personaMenu } from './Palette'

/** An icon in the bar. */
export function BarButton({ icon, label, href, onClick, filled }: { icon: IconName; label: string; href?: string; onClick?: (e: MouseEvent<HTMLElement>) => void; filled?: boolean }) {
  const cls = `bar__btn${filled ? ' bar__btn--filled' : ''}`
  return href ? <a className={cls} href={href} aria-label={label}><K.Icon name={icon} size={22} /></a>
    : <button type="button" className={cls} aria-label={label} onClick={onClick}><K.Icon name={icon} size={22} /></button>
}

/** `back`: this page sits under another one; the arrow goes where you came from, or there.
 *  `late`: the page shows its own big heading, so the bar says it only once that has scrolled away. */
export function Bar({ title, back, late, mark, children }: { title: string; back?: string; late?: boolean; mark?: boolean; children?: ReactNode }) {
  const navigate = useNavigate()
  const { items, byId } = useLibrary()
  const [prefs] = usePrefs()
  const box = useRef<HTMLElement>(null)
  useEffect(() => {
    const on = () => { box.current?.toggleAttribute('data-up', scrollY > 6); box.current?.toggleAttribute('data-late', scrollY > 150) }
    on()
    addEventListener('scroll', on, { passive: true })
    return () => removeEventListener('scroll', on)
  }, [])
  const persona = typeof prefs.persona === 'number' ? byId.get(prefs.persona) : undefined
  const f = face(persona)
  return (
    <header className={`bar${back ? ' bar--back' : ''}${late ? ' bar--late' : ''}`} ref={box}>
      {back && (
        <a className="bar__btn" href={back} aria-label={t('bar.back')} onClick={(e) => {
          if (!((window.history.state as { idx?: number } | null)?.idx)) return // opened straight here: the link says where up is
          e.preventDefault()
          navigate(-1)
        }}><K.Icon name="left" size={24} /></a>
      )}
      {late ? <span className="bar__title" aria-hidden="true">{title}</span> : <h1 className={`bar__title${mark ? ' bar__title--mark' : ''}`}>{title}</h1>}
      <div className="bar__acts">
        {children}
        {!back && <BarButton icon="search" label={t('title.search')} onClick={() => openPalette()} />}
        {!back && (
          <button type="button" className="bar__btn bar__me" aria-label={t('bar.you', { name: persona?.name ?? t('pm.director') })}
            onClick={(e) => personaMenu(e.currentTarget, items, prefs.persona as number | null | undefined, navigate)}>
            {persona ? <K.Avatar who={f.who} src={f.src} name={persona.name} size={32} /> : <K.Icon name="eye" size={22} />}
          </button>
        )}
      </div>
    </header>
  )
}

/** A page under another one: its back link and search on a wide screen, the bar on a phone. */
export function SubTop({ back, href, title, late = true, children }: { back: string; href: string; title: string; late?: boolean; children?: ReactNode }) {
  return usePhone() ? <Bar title={title} back={href} late={late}>{children}</Bar> : <K.TopBar back={back} backHref={href} />
}

/** The page's next step, always in reach at the bottom of a phone; it takes the tabs' place. */
export const ActBar = ({ children }: { children: ReactNode }) => <div className="actbar">{children}</div>

const TABS: [string, string, IconName, 'title.home' | 'title.stories' | 'title.characters' | 'title.world' | 'title.you'][] = [
  ['home', '/home', 'home', 'title.home'], ['stories', '/stories', 'chat', 'title.stories'], ['characters', '/characters', 'users', 'title.characters'],
  ['world', '/world', 'globe', 'title.world'], ['you', '/you', 'user', 'title.you'],
]
const UNDER: Record<string, string> = { status: 'home', settings: 'you' }

export function Tabs() {
  const { pathname } = useLocation()
  const at = pathname.split('/')[1]
  return (
    <nav className="tabs" aria-label={t('bar.tabs')}>
      {TABS.map(([id, href, icon, label]) => (
        <a key={id} href={href} className="tab" aria-current={(UNDER[at] ?? at) === id ? 'page' : undefined}
          // the tab you are on takes you back to the top of its page
          onClick={(e) => { if (pathname === href) { e.preventDefault(); scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }) } }}>
          <span className="tab__icon"><K.Icon name={icon} size={22} /></span>
          <span className="tab__label">{t(label)}</span>
        </a>
      ))}
    </nav>
  )
}

/** On a phone the page itself scrolls: a new page starts at its top, and Back finds the old one
 *  where it was left (once its content is there again). */
export function PagePlace() {
  const { key } = useLocation()
  const how = useNavigationType()
  useEffect(() => {
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual'
    const keep = () => places.set(key, scrollY)
    const want = how === 'POP' ? places.get(key) ?? 0 : 0
    scrollTo(0, want)
    let tries = want ? 40 : 0
    const again = setInterval(() => {
      if (tries-- <= 0 || Math.abs(scrollY - want) < 3) return clearInterval(again)
      scrollTo(0, want)
    }, 50)
    const wait = setTimeout(() => addEventListener('scroll', keep, { passive: true }), 120)
    const stop = () => clearInterval(again)
    addEventListener('touchstart', stop, { passive: true, once: true })
    return () => { clearInterval(again); clearTimeout(wait); removeEventListener('scroll', keep); removeEventListener('touchstart', stop) }
  }, [key, how])
  return null
}
const places = new Map<string, number>()

/** What fits on one line of a phone: the chip with the current choice opens the others. */
export function PickChip({ icon, label, options, value, title, onPick }: { icon?: IconName; label?: string; options: [string, string, number?][]; value: string; title: string; onPick: (v: string) => void }) {
  const items = (): MenuItem[] => options.map(([id, l, n]) => ({ label: l, meta: n === undefined ? undefined : String(n), checked: id === value, onSelect: () => onPick(id) }))
  return (
    <button type="button" className="pick" aria-haspopup="menu" aria-label={`${title}: ${options.find(([id]) => id === value)?.[1] ?? ''}`} onClick={(e) => openMenu(e.currentTarget, items(), title)}>
      {icon && <K.Icon name={icon} size={16} />}<span>{label ?? options.find(([id]) => id === value)?.[1]}</span><K.Icon name="down" size={14} />
    </button>
  )
}
