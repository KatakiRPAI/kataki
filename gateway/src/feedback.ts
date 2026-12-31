// Feedback from the website (app/src/sky/Feedback.tsx), mailed to the address the owner set in
// KATAKI_SUPPORT_EMAIL. It carries what the person wrote and saw in the window, and nothing about
// their account that they did not leave in it.
import type { Send } from './auth.ts'

const KINDS: Record<string, string> = { feedback: 'Feedback', bug: 'Bug', suggestion: 'Suggestion' }
const LONGEST = 20_000
const PER_HOUR = 5
// ponytail: counted in this process, so a restart forgets it; a table when there are two gateways
const lately = new Map<string, number[]>()

/** 200 sent, 422 not a report, 429 too many this hour, 502 the mail service refused it. */
export async function feedback(send: Send, support: string, user: string, said: unknown, now = Date.now()): Promise<200 | 422 | 429 | 502> {
  const { kind, report } = (said ?? {}) as { kind?: unknown; report?: unknown }
  if (typeof kind !== 'string' || !Object.hasOwn(KINDS, kind) || typeof report !== 'string' || !report.trim() || report.length > LONGEST) return 422
  for (const [who, times] of lately) if (times.every((t) => t <= now - 3_600_000)) lately.delete(who)
  const mine = (lately.get(user) ?? []).filter((t) => t > now - 3_600_000)
  if (mine.length >= PER_HOUR) return 429
  lately.set(user, [...mine, now]) // before the mail goes, so sending twice at once counts twice
  if ((await send(support, `Kataki: ${KINDS[kind]}`, report)) !== false) return 200
  lately.set(user, (lately.get(user) ?? []).filter((t) => t !== now)) // it did not go: it does not count
  return 502
}
