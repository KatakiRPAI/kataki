// Routes (docs/handoff/kataki-handoff/ROUTES.md). One route table for both hosts: a memory router
// in the desktop app, the browser's own history on the web. Overlays are state, never routes.
import { useEffect, type ReactNode } from 'react'
import { createBrowserRouter, createMemoryRouter, Outlet, useLocation, useNavigate, type RouteObject } from 'react-router'
import { api } from './api'
import { K } from './ds'
import { LibraryProvider, useNarrow } from './hooks'
import { Menus, Toasts } from './overlay'
import { GROUND, usePhone, useTint } from './phone'
import { loadPrefs, setPref, skyTheme, usePrefs } from './prefs'
import { t, type Key } from './strings'
import Home from './sky/Home'
import NotBuilt from './sky/NotBuilt'
import Stories from './sky/Stories'
import NewStory from './sky/NewStory'
import Characters from './sky/Characters'
import Profile from './sky/Profile'
import Editor from './sky/Editor'
import Settings, { last as lastSettings } from './sky/Settings'
import World from './sky/World'
import You from './sky/You'
import Search from './sky/Search'
import FirstRun, { ModelGone, Opening } from './sky/FirstRun'
import { PagePlace, Tabs } from './sky/Bar'
import { Palette } from './sky/Palette'
import { Feedback, openFeedback } from './sky/Feedback'
import { checkBadges } from './sky/Badges'
import DiskFull from './sky/DiskFull'
import Scene from './scene/Scene'

const RAIL: Record<string, string> = {
  Home: '/home', Stories: '/stories', Characters: '/characters', World: '/world', You: '/you',
  'New character': '/characters/new', Settings: '/settings/general',
}
const ACTIVE: Record<string, string> = { home: 'Home', stories: 'Stories', characters: 'Characters', world: 'World', you: 'You', search: 'none', settings: 'Settings', status: 'Home' }

// The window title (ROUTES.md › Title bar text); a story or a character names itself.
const TITLES: [RegExp, Key | null][] = [
  [/^\/welcome/, 'title.firstRun'], [/^\/search/, 'title.search'], [/^\/characters\/new$/, 'title.newCharacter'], [/^\/characters$/, 'title.characters'],
  [/^\/stories\/new$/, 'title.newStory'], [/^\/stories$/, 'title.stories'], [/^\/world$/, 'title.world'], [/^\/you$/, 'title.you'],
  [/^\/settings/, 'title.settings'], [/^\/status\/model$/, 'title.modelGone'], [/^\/(story|characters)\//, null],
]

/** Every in-app link is an <a href="/…"> (the design system's components render real links);
 *  a plain click on one navigates here instead of loading a page. */
function Links({ children }: { children: ReactNode }) {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  useEffect(() => {
    const hit = TITLES.find(([re]) => re.test(pathname))
    if (hit?.[1] === null) return // the page sets its own
    document.title = hit?.[1] === 'title.firstRun' ? t('title.firstRun') : hit ? t('title.page', { page: t(hit[1]!) }) : t('app.name')
  }, [pathname])
  useEffect(() => {
    const on = (e: MouseEvent) => {
      const a = (e.target as Element).closest?.('a[href]')
      const to = a?.getAttribute('href')
      if (!to?.startsWith('/') || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || a!.getAttribute('target')) return
      e.preventDefault()
      navigate(to)
    }
    addEventListener('click', on)
    return () => removeEventListener('click', on)
  }, [navigate])
  // Card grids and story lists (KEYBOARD.md › Focus order): arrows move between their items.
  useEffect(() => {
    const ITEMS = '.ch-card__link, .st-list [role="listitem"], .w-card__open, .sr-row, .ch-row a'
    const on = (e: KeyboardEvent) => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
      const at = document.activeElement as HTMLElement | null
      if (!step || !at?.matches(ITEMS) || e.altKey || e.ctrlKey) return
      const list = at.closest('.ch-grid, .st-list, .wgrid, .sr-list, .card')
      const all = [...(list?.querySelectorAll<HTMLElement>(ITEMS) ?? [])]
      const rtl = document.documentElement.dir === 'rtl' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') ? -1 : 1
      const next = all[all.indexOf(at) + step * rtl]
      if (next) { e.preventDefault(); next.focus() }
    }
    addEventListener('keydown', on)
    return () => removeEventListener('keydown', on)
  }, [])
  return <LibraryProvider>{children}<Palette /><Feedback /><Toasts /><Menus /><DiskFull /></LibraryProvider>
}

/** The Sky: every page outside a story. Rail, the Sky behind, the Night/Day theme. */
function Sky() {
  const { pathname } = useLocation()
  const [prefs, loaded] = usePrefs()
  // back in the Sky (the app opening, or a story left): the moment to say a badge was earned,
  // never in the middle of a scene
  useEffect(() => { if (loaded) checkBadges().catch(() => {}) }, [loaded])
  const theme = skyTheme(prefs)
  const compact = useNarrow(1280) // ROUTES.md › Layout breakpoints: the compact rail below 1280
  const phone = usePhone()
  useTint(GROUND[theme])
  const flip = (to: string) => {
    if (to === 'Day' || to === 'Night') setPref('appearance.theme', to === 'Day' ? 'day' : 'night')
    if (to === 'Feedback') openFeedback('feedback')
  }
  const at = pathname.split('/')[1]
  return (
    <div data-theme={theme} className={`app${compact ? ' app--compact' : ''}`}>
      <div className="app__sky"><K.Sky stars={prefs['appearance.stars'] === false ? 0 : undefined} /></div>
      {phone ? <><PagePlace /><Tabs /></> : <div className="app__rail">
        <K.Rail compact={compact} active={(ACTIVE[at] ?? 'none') as 'Home'} theme={theme} hrefs={{ ...RAIL, Settings: `/settings/${lastSettings.panel}` }} onNavigate={flip} />
      </div>}
      <Outlet />
    </div>
  )
}

const sky = (path: string, element: ReactNode = <NotBuilt />): RouteObject => ({ path, element })

const routes: RouteObject[] = [
  {
    element: <Links><Outlet /></Links>,
    children: [
      { path: '/', element: <Opening /> },
      { path: '/story/:id', element: <Scene /> },
      { path: '/opening', element: <Opening /> },
      { path: '/welcome/*', element: <FirstRun /> },
      {
        element: <Sky />,
        children: [
          sky('/home', <Home />),
          sky('/stories', <Stories />),
          sky('/stories/new', <NewStory />),
          sky('/characters', <Characters />),
          sky('/characters/new', <Editor key="new" />),
          sky('/characters/:id', <Profile />),
          sky('/characters/:id/edit', <Editor key="edit" />),
          sky('/settings', <Settings />),
          sky('/settings/:panel', <Settings />),
          sky('/world', <World />),
          sky('/you', <You />),
          sky('/search', <Search />),
          sky('/status/model', <ModelGone />),
          sky('*'),
        ],
      },
    ],
  },
]

// the web build lives under /app/ (vite --base /app/); the desktop and dev builds at the root
const basename = import.meta.env.BASE_URL.startsWith('/') ? import.meta.env.BASE_URL.replace(/\/$/, '') || '/' : '/'
export const router = window.kataki ? createMemoryRouter(routes, { initialEntries: ['/'] }) : createBrowserRouter(routes, { basename })
document.title = t('app.name')



loadPrefs() // pages opened straight from a link still get the settings

// The desktop smoke test (electron/main.ts › runSmoke) waits for this mark.
api('/health').then(
  () => (document.documentElement.dataset.engine = 'ok'),
  () => (document.documentElement.dataset.engine = 'down'),
)
