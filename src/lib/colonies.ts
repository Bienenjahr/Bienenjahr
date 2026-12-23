import { supabase } from './supabase'
import { q } from './data'
import { cached } from './offline'
import type { BroodTrap } from './trap'
import { loadShares } from './shares'
import type { Apiary, Colony, Harvest, Inspection, MiteCount, MiteTreatment, QueenChange, Reminder } from './types'

/** Erst alle Ableger, dann alle Wirtschaftsvölker, jeweils nach dem Alphabet („Volk 2“ vor „Volk 10“) */
export const sortColonies = <T extends Pick<Colony, 'is_split' | 'name'>>(list: T[]) =>
  [...list].sort((a, b) => Number(b.is_split) - Number(a.is_split) || a.name.localeCompare(b.name, 'de', { numeric: true }))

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
