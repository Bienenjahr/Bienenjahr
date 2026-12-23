import { supabase } from './supabase'
import { q } from './data'
import { isoDay } from './format'
import { cached } from './offline'
import type { BroodTrap } from './trap'
import { loadShares } from './shares'
import type { Apiary, Colony, Harvest, Inspection, MiteCount, MiteTreatment, QueenChange, Reminder } from './types'

/** Darstellung der Völker, je Gerät gespeichert. Die Reihenfolge gilt überall, wo Völker aufgelistet werden. */
export interface ColonyView { compact: boolean; splitsFirst: boolean }
const VIEW = 'voelkeransicht', ORDER = 'voelkerfolge'
const stored = (key: string) => { try { return localStorage.getItem(key) } catch { return null } }
let view: ColonyView = { compact: stored(VIEW) === 'kompakt', splitsFirst: stored(ORDER) !== 'wirtschaft' }
export const colonyView = () => view
export function saveView(next: ColonyView) {
  view = next
  try {
    localStorage.setItem(VIEW, next.compact ? 'kompakt' : 'kacheln')
    localStorage.setItem(ORDER, next.splitsFirst ? 'ableger' : 'wirtschaft')
  } catch { /* gilt dann nur bis zum Neuladen */ }
}

/** Ableger und Wirtschaftsvölker getrennt, in der gewählten Reihenfolge, jeweils nach dem Alphabet („Volk 2“ vor „Volk 10“) */
export const sortColonies = <T extends Pick<Colony, 'is_split' | 'name'>>(list: T[]) =>
  [...list].sort((a, b) => (Number(b.is_split) - Number(a.is_split)) * (view.splitsFirst ? 1 : -1) || a.name.localeCompare(b.name, 'de', { numeric: true }))

/** Tage, seit denen die Bienenflucht liegt; null, wenn keine eingelegt ist */
export const escapeDays = (c: Pick<Colony, 'bee_escape' | 'bee_escape_since'>) =>
  (c.bee_escape ? Math.max(0, Math.round((Date.parse(isoDay()) - Date.parse(c.bee_escape_since ?? isoDay())) / 864e5)) : null)
/** Nach zwei Tagen sollte die Bienenflucht wieder heraus */
export const escapeLate = (c: Pick<Colony, 'bee_escape' | 'bee_escape_since'>) => (escapeDays(c) ?? 0) >= 2

export const loadColonies = (userId: string) =>
  cached('colonies', () => q<Colony[]>(supabase.from('colony_overview').select('*').eq('owner_id', userId).order('name')))
/** Völker einer verbundenen Person */
export const loadColoniesOf = (ownerId: string) =>
  cached(`colonies/${ownerId}`, () => q<Colony[]>(supabase.from('colony_overview').select('*').eq('owner_id', ownerId).order('name')))
/** Standorte einer verbundenen Person; leer, solange sie nicht freigegeben sind */
export const loadSitesOf = (ownerId: string) =>
  cached(`sites/${ownerId}`, () => q<Apiary[]>(supabase.from('apiaries').select('*').eq('owner_id', ownerId).order('name')))
export const loadApiaries = (userId: string) =>
  cached('apiaries', () => q<Apiary[]>(supabase.from('apiaries').select('*').eq('owner_id', userId).order('name')))
export const loadReminders = (userId: string) =>
  cached('reminders', () => q<Reminder[]>(supabase.from('reminders').select('*').eq('owner_id', userId).is('done_at', null).order('due_on').limit(200)))

/** Alle Ernten der angegebenen Völker, neueste zuerst */
export const loadHarvests = (ownerId: string, ids: string[]) => cached(`ernten/${ownerId}`, async () => {
  const all: Harvest[] = []
  for (let i = 0; i < ids.length; i += 40) {
    for (let from = 0; ; from += 1000) {
      const page = await q<Harvest[]>(supabase.from('honey_harvests').select('*').in('colony_id', ids.slice(i, i + 40)).order('harvested_on', { ascending: false }).order('id').range(from, from + 999))
      all.push(...page)
      if (page.length < 1000) break
    }
  }
  return all.sort((a, b) => b.harvested_on.localeCompare(a.harvested_on))
})

/** Legt bei gutem Empfang alles Nötige aufs Gerät, damit die Stockkarten auch am Bienenstand da sind */
export async function prefetch(userId: string) {
  const colonies = [...await loadColonies(userId)]
  for (const s of await loadShares()) if (s.direction === 'in' && s.accepted) {
    colonies.push(...await loadColoniesOf(s.user_id!))
    await loadSitesOf(s.user_id!)
  }
  await Promise.all([loadApiaries(userId), loadReminders(userId)])
  const ids = colonies.filter((c) => c.status === 'active').map((c) => c.id).slice(0, 200)
  if (!ids.length) return
  await cached('recentInspections', () => q<Inspection[]>(supabase.from('hive_inspections').select('*').in('colony_id', ids).order('inspected_on', { ascending: false }).limit(500)))
  await cached('recentHarvests', () => q<Harvest[]>(supabase.from('honey_harvests').select('*').in('colony_id', ids).order('harvested_on', { ascending: false }).limit(500)))
  await cached('recentMites', () => q<MiteCount[]>(supabase.from('mite_counts').select('*').in('colony_id', ids).order('counted_on', { ascending: false }).limit(500)))
  await cached('recentTraps', () => q<BroodTrap[]>(supabase.from('brood_traps').select('*').in('colony_id', ids).order('started_on', { ascending: false }).limit(500)))
  await cached('recentTreatments', () => q<MiteTreatment[]>(supabase.from('mite_treatments').select('*').in('colony_id', ids).order('treated_on', { ascending: false }).limit(500)))
  await cached('recentQueens', () => q<QueenChange[]>(supabase.from('queen_changes').select('*').in('colony_id', ids).order('changed_on', { ascending: false }).limit(500)))
}
