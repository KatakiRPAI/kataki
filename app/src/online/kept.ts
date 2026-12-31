// What this browser keeps of a person's own words: unsent lines (`kataki:draft:…`) and what they
// opened last from search. On a shared browser it must not outlive their sign-in.
const DRAFT = 'kataki:draft:'
const RECENT = 'kataki.recent'
const OWNER = 'kataki.owner'
const each = (use: (s: Storage) => void) => {
  for (const pick of [() => sessionStorage, () => localStorage]) try { use(pick()) } catch { /* no storage here */ }
}

/** Signing out: none of it stays. */
export const forget = (): void => each((s) => {
  for (const key of Object.keys(s)) if (key.startsWith(DRAFT) || key === RECENT || key === OWNER) s.removeItem(key)
})

/** Signed in: what someone else left (their session ended, or another tab signed them out) goes.
 *  The same person signing in again finds their unsent line (S5). */
export function belongsTo(id: string): void {
  each((s) => {
    const was = s.getItem(OWNER)
    if (was && was !== id) for (const key of Object.keys(s)) if (key.startsWith(DRAFT) || key === RECENT) s.removeItem(key)
    s.setItem(OWNER, id)
  })
}
