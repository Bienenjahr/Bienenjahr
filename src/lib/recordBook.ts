import { q } from './data'
import { cached } from './offline'
import { supabase } from './supabase'
import type { Colony, Inspection, MiteTreatment } from './types'

/** Eine Zeile im Bestandsbuch: gleiche Behandlung, zusammengefasst über alle Völker */
export interface BookRow {
  key: string; from: string; to: string | null; product: string; amount: number | null; unit: string; method: string | null; waiting: number | null
  batch: string | null; supplier: string | null; note: string | null; by: string | null; colonies: Colony[]; missing: string[]
}
type Old = Pick<Inspection, 'id' | 'colony_id' | 'inspected_on' | 'varroa_treatment' | 'created_by'>

export const loadBook = (ownerId: string, ids: string[]) => cached(`bestandsbuch/${ownerId}`, async () => {
  const treatments: MiteTreatment[] = [], old: Old[] = []
  for (let i = 0; i < ids.length; i += 40) {
    const some = ids.slice(i, i + 40)
    for (let from = 0; ; from += 1000) {
      const page = await q<MiteTreatment[]>(supabase.from('mite_treatments').select('*').in('colony_id', some).order('treated_on', { ascending: false }).order('id').range(from, from + 999))
      treatments.push(...page)
      if (page.length < 1000) break
    }
    // Früher stand die Behandlung als freier Text in der Durchsicht. Auch das gehört in den Nachweis.
    for (let from = 0; ; from += 1000) {
      const page = await q<Old[]>(supabase.from('hive_inspections').select('id, colony_id, inspected_on, varroa_treatment, created_by').in('colony_id', some).gte('varroa_treatment', '').order('inspected_on', { ascending: false }).order('id').range(from, from + 999))
      old.push(...page.filter((i) => i.varroa_treatment))
      if (page.length < 1000) break
    }
  }
  return { treatments, old }
})

export function toBook({ treatments, old }: { treatments: MiteTreatment[]; old: Old[] }, colonies: Colony[]): BookRow[] {
  const rows = new Map<string, BookRow>()
  const add = (colonyId: string, row: Omit<BookRow, 'key' | 'colonies' | 'missing'>) => {
    const colony = colonies.find((c) => c.id === colonyId)
    if (!colony) return
    const key = JSON.stringify(row)
    const found = rows.get(key)
    if (found) { if (!found.colonies.includes(colony)) found.colonies.push(colony); return }
    const missing = [row.amount === null && 'Menge', row.waiting === null && 'Wartezeit', !row.batch && 'Charge', !row.supplier && 'Bezugsquelle'].filter(Boolean) as string[]
    rows.set(key, { ...row, key, colonies: [colony], missing })
  }
  treatments.forEach((t) => add(t.colony_id, {
    from: t.treated_on, to: t.ended_on, product: t.product, amount: t.amount, unit: t.unit, method: t.method, waiting: t.waiting_days, batch: t.batch, supplier: t.supplier,
    note: t.note, by: t.created_by ?? null,
  }))
  old.forEach((i) => add(i.colony_id, { from: i.inspected_on, to: null, product: i.varroa_treatment!, amount: null, unit: '', method: null, waiting: null, batch: null, supplier: null, note: 'Aus der Durchsicht', by: i.created_by ?? null }))
  return [...rows.values()].sort((a, b) => b.from.localeCompare(a.from))
}
/** "Volk 1, Volk 2 (Standort Obstwiese); Volk 3 (Standort Hausgarten)" */
export function placed(colonies: Colony[], sites: Map<string, string>) {
  const groups = new Map<string, string[]>()
  colonies.forEach((c) => { const s = (c.apiary_id && sites.get(c.apiary_id)) || ''; groups.set(s, [...(groups.get(s) ?? []), c.name]) })
  return [...groups].map(([s, names]) => names.sort((a, b) => a.localeCompare(b, 'de', { numeric: true })).join(', ') + (s ? ` (Standort ${s})` : '')).join('; ')
}
