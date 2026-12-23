import { escapeDays, escapeLate } from './colonies'
import { q } from './data'
import { isoDay } from './format'
import { cached } from './offline'
import { supabase } from './supabase'
import type { Colony } from './types'
import { judge } from './varroa'
import type { MitePoint } from './varroa'

export interface Hint { text: string; urgent: boolean; visit?: boolean }
const daysSince = (date: string, today: string) => Math.round((Date.parse(today) - Date.parse(date.slice(0, 10))) / 864e5)
/** Von April bis August fehlt nach drei Wochen eine Durchsicht. Im Herbst und Winter bleiben die Völker bewusst zu. */
export const CHECK_DAYS = 21
const inSeason = (today: string) => { const m = Number(today.slice(5, 7)); return m >= 4 && m <= 8 }
/** Ältere Zählungen sagen über den heutigen Stand zu wenig */
const COUNT_DAYS = 45

/** Was an einem Volk gerade ansteht; leer, wenn alles in Ordnung ist. treated ist der Tag der letzten Varroa-Behandlung. */
export function hints(c: Colony, points: MitePoint[] = [], treated?: string, today = isoDay()): Hint[] {
  const found: Hint[] = []
  const last = points[points.length - 1], verdict = last && daysSince(last.date, today) <= COUNT_DAYS && !(treated && treated >= last.date) ? judge(last, c) : null
  if (verdict && verdict.tone !== 'green') found.push({ text: `Varroa ${verdict.label.toLowerCase()}`, urgent: verdict.tone === 'red' })
  if (escapeLate(c)) found.push({ text: `Bienenflucht seit ${escapeDays(c)} Tagen`, urgent: true })
  if (inSeason(today)) {
    const days = daysSince(c.last_inspection_on ?? c.created_at, today)
    if (days >= CHECK_DAYS) found.push({ text: !c.last_inspection_on ? 'Noch keine Durchsicht' : days < 100 ? `${days} Tage ohne Durchsicht` : 'Lange ohne Durchsicht', urgent: false, visit: true })
  }
  return found
}

/** Letzte Varroa-Behandlung je Volk (Mittel oder Bannwabe) aus den vergangenen Wochen */
export const loadTreated = (ownerId: string, ids: string[]) => cached(`behandelt/${ownerId}`, async () => {
  const from = isoDay(new Date(Date.now() - COUNT_DAYS * 864e5)), result: Record<string, string> = {}
  const keep = (id: string, date: string) => { if (!result[id] || result[id] < date) result[id] = date }
  for (let i = 0; i < ids.length; i += 40) {
    const some = ids.slice(i, i + 40)
    const [acids, traps] = await Promise.all([
      q<{ colony_id: string; treated_on: string }[]>(supabase.from('mite_treatments').select('colony_id, treated_on').in('colony_id', some).gte('treated_on', from).limit(1000)),
      q<{ colony_id: string; started_on: string }[]>(supabase.from('brood_traps').select('colony_id, started_on').in('colony_id', some).gte('started_on', from).limit(1000)),
    ])
    acids.forEach((t) => keep(t.colony_id, t.treated_on))
    traps.forEach((t) => keep(t.colony_id, t.started_on))
  }
  return result
})
