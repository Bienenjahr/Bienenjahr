import { supabase } from './supabase'
import { q } from './data'
import { cached } from './offline'
import type { Op } from './offline'

export const STATES = { fluessig: 'Flüssig', geruehrt: 'Gerührt', fest: 'Fest' } as const
export type HoneyState = keyof typeof STATES
export const PLACES: Record<string, string> = { hof: 'Ab Hof', markt: 'Markt', laden: 'Laden', andere: 'Andere' }
export const KINDS: Record<string, string> = { verkauf: 'verkauft', verschenkt: 'verschenkt', eigenbedarf: 'selbst verbraucht', verlust: 'kaputt oder verloren' }

/** Gleiche Gebinde einer Sorte. taken_kg ist, was daraus schon abgefüllt wurde. */
export interface Lot {
  id: string; honey_type: string; harvest_year: number; containers: number; kg_each: number; water_content: number | null; state: HoneyState
  stored_on: string; note: string | null; taken_kg: number; rest_of: string | null
}
/** Eine Abfüllung: stock Gläser sind davon noch da */
export interface Jars {
  id: string; lot_id: string | null; honey_type: string; harvest_year: number; water_content: number | null; jar_g: number
  filled: number; stock: number; price: number; best_before: string | null; filled_on: string
  /** Pfand je Glas */
  deposit?: number
}
export interface SaleItem { id: string; sale_id: string; honey_type: string; harvest_year: number; jar_g: number; quantity: number; amount: number; deposit?: number }
/** amount ist der Honig, deposit das Pfand dazu */
export interface Sale { id: string; kind: string; place: string | null; sold_on: string; amount: number; deposit?: number; created_at: string; items: SaleItem[]; waiting?: boolean }
export interface Store { lots: Lot[]; jars: Jars[]; sales: Sale[] }
export interface SaleArgs { _id: string; _kind: string; _place: string | null; _on: string; _amount: number; _items: { id: string; quantity: number }[]; _deposit?: boolean }

async function all<T>(table: string, me: string): Promise<T[]> {
  const rows: T[] = []
  for (let from = 0; ; from += 1000) {
    const page = await q<T[]>(supabase.from(table).select('*').eq('owner_id', me).order('id').range(from, from + 999))
    rows.push(...page)
    if (page.length < 1000) return rows
  }
}
export const loadStore = (me: string) => cached('honiglager', async (): Promise<Store> => {
  const [lots, jars, sales, items] = await Promise.all([all<Lot>('honey_lots', me), all<Jars>('honey_jars', me), all<Omit<Sale, 'items'>>('honey_sales', me), all<SaleItem>('honey_sale_items', me)])
  const grouped = new Map<string, SaleItem[]>()
  items.forEach((i) => grouped.set(i.sale_id, [...(grouped.get(i.sale_id) ?? []), i]))
  return { lots, jars, sales: sales.map((s) => ({ ...s, items: grouped.get(s.id) ?? [] })) }
})

/** Spielt ein, was noch auf Empfang wartet, damit Bestand und Einnahmen auch auf dem Markt sofort stimmen */
export function withWaiting(store: Store, ops: Op[]): Store {
  let { lots, jars, sales } = store
  for (const o of ops) {
    if (o.error) continue
    if (o.kind === 'insert' && o.table === 'honey_lots') lots = [...lots, ...o.rows.filter((r) => !lots.some((l) => l.id === r.id)).map((r) => ({ taken_kg: 0, rest_of: null, ...r }) as Lot)]
    if (o.kind !== 'sale' || sales.some((s) => s.id === o.args._id)) continue
    const { _id, _kind, _place, _on, _amount, _items, _deposit } = o.args
    const picked = _items.flatMap(({ id, quantity }) => { const j = jars.find((x) => x.id === id); return j ? [{ j, quantity }] : [] })
    const shares = split(_amount, picked.map(({ j, quantity }) => j.price * quantity), picked.map((p) => p.quantity))
    sales = [...sales, { id: _id, kind: _kind, place: _place, sold_on: _on, amount: _amount, deposit: _deposit ? round(sum(picked, ({ j, quantity }) => deposit(j) * quantity), 2) : 0, created_at: o.at, waiting: true,
      items: picked.map(({ j, quantity }, i) => ({ id: `${_id}/${j.id}`, sale_id: _id, honey_type: j.honey_type, harvest_year: j.harvest_year, jar_g: j.jar_g, quantity, amount: shares[i], deposit: _deposit ? round(deposit(j) * quantity, 2) : 0 })) }]
    jars = jars.map((j) => ({ ...j, stock: Math.max(0, j.stock - (_items.find((i) => i.id === j.id)?.quantity ?? 0)) }))
  }
  return { lots, jars, sales }
}
/** Teilt den eingenommenen Betrag nach Listenpreis auf, auf den Cent genau */
function split(total: number, listed: number[], pieces: number[]) {
  const by = listed.some(Boolean) ? listed : pieces, sum = by.reduce((a, b) => a + b, 0)
  let open = Math.round(total * 100)
  return by.map((v, i) => { const part = i === by.length - 1 ? open : Math.min(open, Math.round((total * 100 * v) / sum)); open -= part; return part / 100 })
}

export const round = (n: number, digits = 3) => Math.round(n * 10 ** digits) / 10 ** digits
/** Pfand; fehlt in Daten, die noch aus einer älteren Fassung auf dem Gerät liegen */
export const deposit = (x: { deposit?: number }) => Number(x.deposit ?? 0)
export const lotKg = (l: Lot) => round(l.containers * l.kg_each)
export const jarsKg = (j: Jars) => round((j.stock * j.jar_g) / 1000)
export const sum = <T>(list: T[], of: (x: T) => number) => round(list.reduce((n, x) => n + of(x), 0))
export const fmtSize = (g: number) => (g >= 1000 ? `${String(g / 1000).replace('.', ',')} kg` : `${g} g`)
export const jarWord = (n: number) => (n === 1 ? 'Glas' : 'Gläser')
/** Ab hier ist der Honig zu feucht für das Glas des Deutschen Imkerbunds; Heidehonig darf mehr haben */
export const waterLimit = (type: string) => (/heide/i.test(type) ? 21.4 : 18)

/** Zeilen fürs Honigbuch: eine je Abfüllung, dazu Honig, der noch nicht abgefüllt ist. Zurückgelagerte Reste zählen zur ursprünglichen Ernte. */
export function honeyBook({ lots, jars }: Pick<Store, 'lots' | 'jars'>) {
  const root = (l: Lot): Lot => { const up = l.rest_of ? lots.find((x) => x.id === l.rest_of) : undefined; return up ? root(up) : l }
  const rows: { type: string; year: number; stored: string | null; kg: number | null; water: number | null; jars: Jars | null; again?: boolean }[] = []
  for (const l of lots.filter((x) => root(x) === x)) {
    const family = lots.filter((x) => root(x) === l), ids = family.map((x) => x.id)
    const base = { type: l.honey_type, year: l.harvest_year, stored: l.stored_on, kg: sum(family, (x) => lotKg(x) + Number(x.taken_kg)), water: l.water_content }
    const own = jars.filter((j) => j.lot_id && ids.includes(j.lot_id)).sort((a, b) => a.filled_on.localeCompare(b.filled_on))
    rows.push(...(own.length ? own.map((j, i) => ({ ...base, jars: j, again: i > 0 })) : [{ ...base, jars: null }]))
  }
  for (const j of jars.filter((x) => !x.lot_id || !lots.some((l) => l.id === x.lot_id))) rows.push({ type: j.honey_type, year: j.harvest_year, stored: null, kg: null, water: j.water_content, jars: j })
  return rows.sort((a, b) => b.year - a.year || a.type.localeCompare(b.type, 'de')) // sonst bleibt die Reihenfolge, Abfüllungen einer Ernte stehen also zusammen
}
