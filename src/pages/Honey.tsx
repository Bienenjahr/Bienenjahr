import { useRef, useState } from 'react'
import { LuPlus } from 'react-icons/lu'
import { useMe } from '../lib/auth'
import { loadApiaries, loadColonies, loadHarvests, sortColonies } from '../lib/colonies'
import { useLoad } from '../lib/data'
import { fmtDate, fmtKg, isoDay, orNull, parseNum, requireNum, UserError } from '../lib/format'
import { QUEUED, saveOrQueue, useOnSynced, useSync } from '../lib/offline'
import { Link } from '../lib/router'
import type { Apiary, Colony, Harvest } from '../lib/types'
import { Button, Card, cx, Empty, FormModal, Loaded, Tabs, TextField, toast, useForm } from '../components/ui'
import { PickMany } from '../components/Toggle'
import { colonyKind } from '../components/Hive'
import { Page } from '../components/Layout'
import { groupByApiary } from './QuickEntry'
import { HarvestToStore } from './HoneyStore'
import type { HarvestInfo } from './HoneyStore'

const NO_TYPE = 'Ohne Angabe'
const sumBy = (list: Harvest[], key: (h: Harvest) => string) => {
  const sums = new Map<string, number>()
  list.forEach((h) => sums.set(key(h), (sums.get(key(h)) ?? 0) + Number(h.amount_kg)))
  return [...sums].sort((a, b) => b[1] - a[1])
}

/** Honig aller eigenen Völker: Jahressummen, Sorten, Ertrag je Volk, und eine Ernte für mehrere Völker eintragen */
export function Honey() {
  const { me } = useMe()
  const [year, setYear] = useState('')
  const [adding, setAdding] = useState(false)
  const [store, setStore] = useState<HarvestInfo | null>(null)
  const fresh = useRef<HarvestInfo | null>(null)
  const state = useLoad(async () => {
    const [colonies, apiaries] = await Promise.all([loadColonies(me.id), loadApiaries(me.id)])
    return { colonies, apiaries, harvests: await loadHarvests(me.id, colonies.map((c) => c.id)) }
  }, [me.id])
  useOnSynced(state.reload)
  const { ops } = useSync()
  const active = state.data?.colonies.filter((c) => c.status === 'active') ?? []
  return (
    <Page title="Honig" back={{ to: '/voelker', label: 'Völker' }}>
      {active.length > 0 && <Button full onClick={() => setAdding(true)}><LuPlus className="size-5" /> Ernte für mehrere Völker</Button>}
      <Loaded state={state} text="Ernten werden geladen …">
        {({ colonies, harvests }) => {
          const waiting = ops.flatMap((o) => (o.kind === 'insert' && o.table === 'honey_harvests' && !o.error ? (o.rows as Harvest[]) : [])).filter((w) => colonies.some((c) => c.id === w.colony_id) && !harvests.some((h) => h.id === w.id))
          const all = [...waiting, ...harvests]
          if (!all.length) return <Empty title="Noch keine Ernte" text={active.length ? 'Trag deine erste Ernte ein. Danach siehst du hier die Summe pro Jahr.' : 'Lege zuerst ein Volk an, dann kannst du Ernten eintragen.'} />
          const years = sumBy(all, (h) => h.harvested_on.slice(0, 4)).sort((a, b) => b[0].localeCompare(a[0]))
          const now = years.some(([y]) => y === year) ? year : years[0][0]
          const list = all.filter((h) => h.harvested_on.startsWith(now)), total = years.find(([y]) => y === now)![1]
          const each = sumBy(list, (h) => h.colony_id), best = Math.max(...years.map(([, kg]) => kg))
          return (
            <>
              <Card>
                <p className="text-ink-soft">Honig {now}</p>
                <p className="text-4xl font-black leading-tight">{fmtKg(total)}</p>
                <p className="text-ink-soft">{each.length === 1 ? 'aus einem Volk' : `aus ${each.length} Völkern, im Schnitt ${fmtKg(Math.round((total / each.length) * 10) / 10)}`}</p>
                <h2 className="mb-1 mt-4 text-lg font-extrabold">Alle Jahre</h2>
                <ul className="grid gap-1">
                  {years.map(([y, kg]) => (
                    <li key={y}>
                      <button type="button" aria-pressed={y === now} onClick={() => setYear(y)} className={cx('flex min-h-12 w-full items-center gap-3 rounded-xl px-2', y === now ? 'bg-honey-100' : 'hover:bg-honey-50')}>
                        <span className="w-11 text-left font-bold">{y}</span>
                        <span className="h-7 min-w-0 flex-1"><span className="block h-full rounded-md bg-honey-400" style={{ width: `${(kg / best) * 100}%` }} /></span>
                        <span className="w-20 text-right font-extrabold">{fmtKg(kg)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </Card>
              <Card>
                <h2 className="text-xl font-extrabold">Nach Sorte {now}</h2>
                <Sums rows={sumBy(list, (h) => h.honey_type?.trim() || NO_TYPE).map(([name, kg]) => ({ key: name, name, kg }))} />
              </Card>
              <Card>
                <h2 className="text-xl font-extrabold">Nach Volk {now}</h2>
                <Sums rows={each.map(([id, kg]) => { const c = colonies.find((x) => x.id === id)!; return { key: id, name: c.name, kg, colony: c } })} />
              </Card>
            </>
          )
        }}
      </Loaded>
      {adding && state.data && <HarvestMany colonies={active} apiaries={state.data.apiaries} onClose={() => { setAdding(false); setStore(fresh.current); fresh.current = null }} onSaved={(h) => { fresh.current = h; state.reload() }} />}
      {store && <HarvestToStore harvest={store} onClose={() => setStore(null)} />}
    </Page>
  )
}

const Sums = ({ rows }: { rows: { key: string; name: string; kg: number; colony?: Colony }[] }) => (
  <ul className="mt-1">
    {rows.map(({ key, name, kg, colony }) => (
      <li key={key} className="flex min-h-12 items-center gap-3 border-b border-honey-200 py-1 last:border-0">
        {colony && <span className={cx('size-4 shrink-0 rounded-full', colonyKind(colony).band)} role="img" aria-label={colonyKind(colony).label} />}
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{colony ? <Link to={`/voelker/${colony.id}`} className="inline-flex min-h-11 items-center underline decoration-honey-500 underline-offset-4">{name}</Link> : name}</span>
        <span className="font-extrabold">{fmtKg(kg)}</span>
      </li>
    ))}
  </ul>
)

/** Teilt die Gesamtmenge auf 10 g genau auf. Der Rest geht an die ersten Völker, damit die Summe stimmt. */
export function shareOut(total: number, n: number) {
  const units = Math.round(total * 100), base = Math.floor(units / n), rest = units - base * n
  return Array.from({ length: n }, (_, i) => (base + (i < rest ? 1 : 0)) / 100)
}

function HarvestMany({ colonies, apiaries, onClose, onSaved }: { colonies: Colony[]; apiaries: Apiary[]; onClose: () => void; onSaved: (fresh: HarvestInfo) => void }) {
  const { f, set } = useForm({ date: isoDay(), type: '', water: '', total: '' })
  const [mode, setMode] = useState<'gesamt' | 'einzeln'>('gesamt')
  const [picked, setPicked] = useState<string[]>([])
  const [each, setEach] = useState<Record<string, string>>({})
  const made = useRef<Record<string, string>>({}) // gleiche ids bei einem zweiten Versuch: keine doppelten Einträge
  const chosen = sortColonies(colonies.filter((c) => picked.includes(c.id)))
  let preview = ''
  if (mode === 'gesamt' && chosen.length) { try { const kg = parseNum(f.total, 'Menge'); if (kg) preview = `Das sind etwa ${fmtKg(Math.round((kg / chosen.length) * 100) / 100)} je Volk.` } catch { /* Hinweis erst bei gültiger Zahl */ } }
  const save = async () => {
    if (!chosen.length) throw new UserError('Wähle mindestens ein Volk aus.')
    const total = mode === 'gesamt' ? requireNum(f.total, 'Menge', { min: 0.01 * chosen.length, max: 9999 }) : 0
    const amounts = mode === 'gesamt' ? shareOut(total, chosen.length) : chosen.map((c) => requireNum(each[c.id] ?? '', `Menge bei ${c.name}`, { min: 0.01, max: 9999 }))
    const water_content = parseNum(f.water, 'Wassergehalt', { min: 5, max: 40 })
    const rows = chosen.map((c, i) => ({
      id: (made.current[c.id] ??= crypto.randomUUID()), colony_id: c.id, harvested_on: f.date, amount_kg: amounts[i], honey_type: orNull(f.type), water_content, harvested_combs: null, harvested_supers: null,
    }))
    const sum = Math.round(amounts.reduce((n, x) => n + x, 0) * 100) / 100
    const result = await saveOrQueue([{ id: rows[0].id, kind: 'insert', table: 'honey_harvests', rows, label: `Ernte vom ${fmtDate(f.date)}, ${fmtKg(sum)}, ${rows.length === 1 ? chosen[0].name : `${rows.length} Völker`}` }])
    toast(result === 'queued' ? QUEUED : `${fmtKg(sum)} Honig eingetragen`)
    onSaved({ kg: sum, type: f.type.trim(), water: water_content, date: f.date })
  }
  return (
    <FormModal title="Ernte für mehrere Völker" onSave={save} onClose={onClose}>
      <div className="grid gap-4">
        {groupByApiary(colonies, apiaries).map((g) => <PickMany key={g.id} title={g.name} items={g.list} picked={picked} onChange={setPicked} />)}
      </div>
      <TextField label="Datum" type="date" required value={f.date} onChange={set('date')} />
      <div className="grid grid-cols-2 gap-4">
        <TextField label="Honigsorte / Tracht" placeholder="z. B. Raps" value={f.type} onChange={set('type')} />
        <TextField label="Wassergehalt" decimal suffix="%" value={f.water} onChange={set('water')} />
      </div>
      <Tabs label="Menge" tabs={{ gesamt: 'Gesamtmenge', einzeln: 'Je Volk' }} value={mode} onChange={setMode} />
      {mode === 'gesamt' ? <TextField label="Menge insgesamt" decimal required suffix="kg" hint={preview || 'Die App verteilt sie gleichmäßig auf die ausgewählten Völker.'} value={f.total} onChange={set('total')} />
        : chosen.length ? <div className="grid grid-cols-2 gap-4">{chosen.map((c) => <TextField key={c.id} label={c.name} decimal required suffix="kg" value={each[c.id] ?? ''} onChange={(v) => setEach((old) => ({ ...old, [c.id]: v }))} />)}</div>
          : <p className="text-ink-soft">Wähle oben zuerst die Völker aus.</p>}
    </FormModal>
  )
}
