import { q } from './data'
import { isoDay } from './format'
import { cached, readCache } from './offline'
import { supabase } from './supabase'
import type { BroodTrap } from './trap'
import type { Colony, Inspection, MiteCount, MiteTreatment } from './types'

/** Ein Messpunkt im Verlauf, aus einer Zählung oder aus einer Durchsicht */
export interface MitePoint { id: string; date: string; value: number; count?: MiteCount }
export interface Treatment { id: string; date: string; text: string }
type Slim = Pick<Inspection, 'id' | 'colony_id' | 'inspected_on' | 'varroa_per_day' | 'varroa_treatment'>

export const perDay = (mites: number, days: number) => Math.round((mites / days) * 100) / 100

export const loadTraps = (colonyId: string) => cached(`traps/${colonyId}`,
  () => q<BroodTrap[]>(supabase.from('brood_traps').select('*').eq('colony_id', colonyId).order('started_on', { ascending: false }).limit(50)),
  async () => (await readCache<BroodTrap[]>('recentTraps'))?.filter((t) => t.colony_id === colonyId))

export const loadTreatments = (colonyId: string) => cached(`treatments/${colonyId}`,
  () => q<MiteTreatment[]>(supabase.from('mite_treatments').select('*').eq('colony_id', colonyId).order('treated_on', { ascending: false }).limit(200)),
  async () => (await readCache<MiteTreatment[]>('recentTreatments'))?.filter((t) => t.colony_id === colonyId))

export async function loadVarroa(colonyId: string) {
  const [counts, inspections, traps, acids] = await Promise.all([
    cached(`mites/${colonyId}`, () => q<MiteCount[]>(supabase.from('mite_counts').select('*').eq('colony_id', colonyId).order('counted_on', { ascending: false }).limit(1000)),
      async () => (await readCache<MiteCount[]>('recentMites'))?.filter((m) => m.colony_id === colonyId)),
    cached(`miteInspections/${colonyId}`, () => q<Slim[]>(supabase.from('hive_inspections').select('id, colony_id, inspected_on, varroa_per_day, varroa_treatment').eq('colony_id', colonyId).order('inspected_on', { ascending: false }).limit(1000)),
      async () => (await readCache<Slim[]>('recentInspections'))?.filter((i) => i.colony_id === colonyId)),
    loadTraps(colonyId),
    loadTreatments(colonyId),
  ])
  return { counts, inspections, traps, acids }
}
export function toPoints(counts: MiteCount[], inspections: Slim[], traps: BroodTrap[] = [], acids: MiteTreatment[] = []) {
  const points: MitePoint[] = [
    ...counts.map((c) => ({ id: c.id, date: c.counted_on, value: perDay(c.mites, c.days), count: c })),
    ...inspections.filter((i) => i.varroa_per_day !== null && i.varroa_per_day !== undefined).map((i) => ({ id: i.id, date: i.inspected_on, value: i.varroa_per_day! })),
  ].sort((a, b) => a.date.localeCompare(b.date))
  const treatments: Treatment[] = [...traps.map((t) => ({ id: t.id, date: t.started_on, text: 'Bannwabenverfahren' })),
    ...acids.map((t) => ({ id: t.id, date: t.treated_on, text: t.product })), ...inspections.filter((i) => i.varroa_treatment).map((i) => ({ id: i.id, date: i.inspected_on, text: i.varroa_treatment! }))]
  return { points, treatments }
}

/**
 * Richtwerte für den natürlichen Milbenfall pro Tag, [auffällig, kritisch], nach Monat (0 = Januar).
 * Wirtschaftsvölker: Juli ab 5 bis 10 behandeln (AG der Bieneninstitute, "Varroa unter Kontrolle"), über 10 kritisch (LAVES Celle).
 * August/September: gleiche Spanne, weil veröffentlichte Werte zwischen 5 und 10 liegen. Oktober/November: unter 0,5 (AG der Bieneninstitute).
 * Ableger im ersten Jahr: über 5 kritisch (Juli: LAVES Celle, Dr. Pia Aumeier; August: Behandlungskonzept). Einzelne Quellen warnen im August schon ab 2.
 * Für die übrigen Monate gibt es keinen einheitlichen Wert, dort bewertet die App nicht.
 */
const FULL: Record<number, [number, number]> = { 6: [5, 10], 7: [5, 10], 8: [5, 10], 9: [0.5, 0.5], 10: [0.5, 0.5] }
const YOUNG: Record<number, [number, number]> = { ...FULL, 6: [2, 5], 7: [2, 5], 8: [2, 5] }
type Kind = Pick<Colony, 'is_split' | 'created_at' | 'promoted_on'>
/** Ein Ableger zählt im Jahr, in dem er angelegt wurde, als Jungvolk; danach als Wirtschaftsvolk. Das gilt auch, wenn er inzwischen eines ist. */
export const isYoung = (c: Kind, year: number) => (c.is_split || Boolean(c.promoted_on)) && Number(c.created_at.slice(0, 4)) === year
export const limitAt = (c: Kind, year: number, month: number) => (isYoung(c, year) ? YOUNG : FULL)[month]
export const limitFor = (c: Kind, date: string) => limitAt(c, Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1)
export function judge(p: MitePoint, colony: Kind): { tone: 'green' | 'honey' | 'red'; label: string; text: string } | null {
  const limit = limitFor(colony, p.date)
  if (!limit) return null
  if (p.value > limit[1]) return { tone: 'red', label: 'Kritisch', text: 'Der Wert liegt über dem Richtwert für diesen Monat. Behandle zeitnah oder hol dir Rat bei deinem Bienensachverständigen.' }
  if (p.value > limit[0]) return { tone: 'honey', label: 'Auffällig', text: 'Der Wert nähert sich der kritischen Grenze. Zähl in den nächsten Tagen noch einmal und plane die Behandlung.' }
  return { tone: 'green', label: 'Unauffällig', text: 'Der Wert liegt unter dem Richtwert für diesen Monat.' }
}

export const yearAgo = () => isoDay(new Date(Date.now() - 365 * 864e5))
/** Messwerte der letzten 12 Monate für viele Völker auf einmal, für die Karten in der Übersicht */
export async function loadCardMites(ownerId: string, ids: string[]): Promise<Record<string, MitePoint[]>> {
  if (!ids.length) return {}
  return cached(`varroaKarten/${ownerId}`, async () => {
    const from = yearAgo()
    const result: Record<string, MitePoint[]> = {}
    for (let i = 0; i < ids.length; i += 40) {
      const some = ids.slice(i, i + 40)
      const [counts, inspections] = await Promise.all([
        q<MiteCount[]>(supabase.from('mite_counts').select('*').in('colony_id', some).gte('counted_on', from).order('counted_on', { ascending: false }).limit(1000)),
        q<Slim[]>(supabase.from('hive_inspections').select('id, colony_id, inspected_on, varroa_per_day, varroa_treatment').in('colony_id', some).gte('inspected_on', from).gte('varroa_per_day', 0).order('inspected_on', { ascending: false }).limit(1000)),
      ])
      for (const id of some) result[id] = toPoints(counts.filter((c) => c.colony_id === id), inspections.filter((x) => x.colony_id === id)).points
    }
    return result
  })
}
