// What a phone needs that CSS can't do alone: the keyboard's height, pulling a sheet down to
// close it, and the phone's own Back button closing what is open.
import { useEffect, useRef, useSyncExternalStore, type RefObject } from 'react'

/** The same test as phone.css: a narrow window, or a phone on its side. */
const PHONE = '(max-width: 599px), (max-height: 499px) and (pointer: coarse)'
export const isPhone = () => matchMedia(PHONE).matches
export const usePhone = () => useSyncExternalStore((f) => { const m = matchMedia(PHONE); m.addEventListener('change', f); return () => m.removeEventListener('change', f) }, isPhone)
/** Fingers: opening a page or a sheet must not bring the keyboard up by itself. */
export const isTouch = () => matchMedia('(pointer: coarse)').matches

// --vvh is the height really on screen (iOS keeps 100dvh when its keyboard is up); data-kb says
// the keyboard is up, so the tabs make room for it.
const root = document.documentElement
const writes = (el: Element | null) => !!el?.matches('textarea, [contenteditable="true"], input:not([type=checkbox], [type=radio], [type=range], [type=file], [type=button], [type=color])')
function measure() {
  const v = window.visualViewport
  if (!v || v.scale > 1.01) return // pinched in: the page stays as it was
  const zoom = Number(root.style.zoom) || 1 // larger text (Appearance) zooms the page, and these lengths with it
  root.style.setProperty('--vvh', `${Math.floor(v.height / zoom)}px`)
  root.style.setProperty('--vvt', `${Math.round(v.offsetTop / zoom)}px`)
  root.toggleAttribute('data-kb', isPhone() && writes(document.activeElement) && v.height < screen.height * 0.72)
}
measure()
visualViewport?.addEventListener('resize', measure)
let zoomed = root.style.zoom
new MutationObserver(() => { if (root.style.zoom !== zoomed) { zoomed = root.style.zoom; measure() } }).observe(root, { attributeFilter: ['style'] })
visualViewport?.addEventListener('scroll', measure)
addEventListener('focusin', measure)
addEventListener('focusout', () => setTimeout(measure, 60))

type Watcher = { onclose: (() => void) | null; destroy: () => void }

/** A sheet at the bottom of a phone: pull its top down to close it; Android's Back closes it too. */
export function useSheet(box: RefObject<HTMLElement | null>, on: boolean, close: () => void) {
  const shut = useRef(close)
  shut.current = close
  useEffect(() => {
    const el = box.current
    if (!on || !el || !isPhone()) return
    let watcher: Watcher | undefined
    try {
      const W = (window as unknown as { CloseWatcher?: new () => Watcher }).CloseWatcher
      if (W) { watcher = new W(); watcher.onclose = () => shut.current() }
    } catch { /* an older browser: Back leaves the page, as before */ }
    let sheet: HTMLElement | null = null
    let y0 = 0, t0 = 0, dy = 0
    const down = (e: TouchEvent) => {
      const at = e.target as Element
      sheet = at.closest<HTMLElement>('[data-sheet] > .k-menu, .ov__win:not(.ov__win--top) > *, .ov__at > *')
      // from its top edge or its heading; further down, a finger scrolls the sheet
      if (!sheet || e.touches[0].clientY - sheet.getBoundingClientRect().top > 76 || sheet.scrollTop > 0 || at.closest('input, textarea, select')) { sheet = null; return }
      y0 = e.touches[0].clientY; t0 = e.timeStamp; dy = 0
    }
    const move = (e: TouchEvent) => {
      if (!sheet) return
      dy = Math.max(0, e.touches[0].clientY - y0)
      if (dy > 4) { e.preventDefault(); sheet.style.transition = 'none'; sheet.style.transform = `translateY(${dy}px)` }
    }
    const up = (e: TouchEvent) => {
      if (!sheet) return
      const gone = dy > 110 || (dy > 30 && dy / Math.max(1, e.timeStamp - t0) > 0.5)
      if (gone) shut.current()
      else { sheet.style.transition = 'transform 200ms cubic-bezier(.2,.8,.2,1)'; sheet.style.transform = '' }
      sheet = null
    }
    el.addEventListener('touchstart', down, { passive: true })
    el.addEventListener('touchmove', move, { passive: false })
    el.addEventListener('touchend', up)
    el.addEventListener('touchcancel', up)
    return () => {
      watcher?.destroy()
      el.removeEventListener('touchstart', down); el.removeEventListener('touchmove', move)
      el.removeEventListener('touchend', up); el.removeEventListener('touchcancel', up)
    }
  }, [box, on])
}

/** The phone's own bar above the page takes the colour of what is under it. */
export function useTint(colour: string) {
  useEffect(() => { document.querySelector('meta[name="theme-color"]')?.setAttribute('content', colour) }, [colour])
}
export const GROUND = { night: '#0a1028', day: '#edf2ff', scene: '#1a100b' }
