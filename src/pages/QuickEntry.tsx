import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useMe } from '../lib/auth'
import { loadApiaries, loadColonies, loadColoniesOf, loadSitesOf, sortColonies } from '../lib/colonies'
import { useLoad } from '../lib/data'
import { isoDay, orNull, parseNum, UserError } from '../lib/format'
import { QUEUED, saveOrQueue, useSync, withPending } from '../lib/offline'
import { navigate } from '../lib/router'
import { viewing } from '../lib/shares'
import { ACIDS, INSERTS, SINCE, STRENGTH } from '../lib/types'
import type { Acid, Apiary, Colony, Insert } from '../lib/types'
import { Button, Card, Check, cx, Empty, ErrorBox, Loaded, Select, TextArea, TextField, toast, useAction, useForm } from '../components/ui'
import { PickMany, Toggle } from '../components/Toggle'
import { colonyKind } from '../components/Hive'
import { Page } from '../components/Layout'
import { ChangeRows, readChanges } from './ColonyDetail'
import type { ChangeRow } from './ColonyDetail'
import { readTreatment, TreatmentFields, treatmentValues } from './Treatments'
import { RemindField, remindOp } from './Reminders'

interface Quick { queen: boolean; eggs: boolean; brood: boolean; strength: string; food: string; notes: string }
const EMPTY: Quick = { queen: false, eggs: false, brood: false, strength: '', food: '', notes: '' }

export function QuickEntry() {
  const { me } = useMe()
  const other = viewing.current
  const { ops } = useSync()
  const state = useLoad(async () => {
    const [colonies, apiaries] = await (other ? Promise.all([loadColoniesOf(other), loadSitesOf(other)]) : Promise.all([loadColonies(me.id), loadApiaries(me.id)]))
    return { colonies: colonies.filter((c) => c.status === 'active'), apiaries, own: !other }
  }, [me.id, other])
  return (
    <Page title="Schnelleingabe" back={{ to: '/voelker', label: 'Völker' }}>
      <Loaded state={state} text="Deine Völker werden geladen …">
        {(d) => d.colonies.length ? <QuickForm {...d} colonies={withPending(d.colonies, ops)} /> : <Empty title="Noch keine Völker" text="Lege zuerst ein Volk an, dann kannst du mehrere auf einmal eintragen." />}
      </Loaded>
    </Page>
  )
}

export function groupByApiary(unsorted: Colony[], apiaries: Apiary[]) {
  const colonies = sortColonies(unsorted)
  const known = new Set(apiaries.map((a) => a.id))
  return [
    ...apiaries.map((a) => ({ id: a.id, name: a.name, list: colonies.filter((c) => c.apiary_id === a.id) })),
    { id: '', name: apiaries.length ? 'Ohne Standort' : 'Völker', list: colonies.filter((c) => !c.apiary_id || !known.has(c.apiary_id)) },
  ].filter((g) => g.list.length)
}

function QuickForm({ colonies, apiaries, own }: { colonies: Colony[]; apiaries: Apiary[]; own: boolean }) {
  const { f, set } = useForm({ date: isoDay(), weather: '', actions: '', days: '', remind: 'Nächste Durchsicht' })
  const [acid, setAcid] = useState<Acid | ''>('')
  const treatment = useForm(treatmentValues('ameisensaeure', null))
  const made = useRef<Record<string, string>>({}) // gleiche ids bei einem zweiten Versuch
  const idFor = (key: string) => (made.current[key] ??= crypto.randomUUID())
  const [picked, setPicked] = useState<string[]>([])
  const [each, setEach] = useState<Record<string, Quick>>({})
  const [changes, setChanges] = useState<ChangeRow[]>([])
  const [adjust, setAdjust] = useState(true)
  const { busy, error, run } = useAction()
  const [inserts, setInserts] = useState<Record<Insert, string>>({ queen_excluder: '', bee_escape: '' })
  const patch = (id: string, part: Partial<Quick>) => setEach((old) => ({ ...old, [id]: { ...(old[id] ?? EMPTY), ...part } }))
  const chosen = sortColonies(colonies.filter((c) => picked.includes(c.id)))

  const save = (e: FormEvent) => {
    e.preventDefault()
    run(async () => {
      if (!chosen.length) throw new UserError('Wähle mindestens ein Volk aus.')
      const shared = readChanges(changes)
      const dose = acid ? readTreatment({ ...treatment.f, from: f.date }) : null
      const moves = own ? (Object.keys(INSERTS) as Insert[]).filter((k) => inserts[k]).map((k) => ({ key: k, on: inserts[k] === 'in' })) : []
      // Steht auch auf der Stockkarte, damit man später sieht, wann eingelegt und herausgenommen wurde
      const actions = [f.actions.trim(), ...moves.map((m) => `${INSERTS[m.key]} ${m.on ? 'eingelegt' : 'herausgenommen'}`)].filter(Boolean).join(', ')
      const rows = chosen.map((c) => {
        const x = each[c.id] ?? EMPTY
        return {
          id: idFor(`d${c.id}`), colony_id: c.id, inspected_on: f.date, weather: orNull(f.weather), actions: orNull(actions),
          changes: shared, queen_seen: x.queen, eggs_seen: x.eggs, brood_seen: x.brood, colony_strength: orNull(x.strength),
          food_stores_kg: parseNum(x.food, `Futtervorrat bei ${c.name}`, { max: 200 }), notes: orNull(x.notes),
        }
      })
      const names = chosen.map((c) => c.name).join(', ')
      const result = await saveOrQueue([
        { id: idFor('durchsichten'), kind: 'inspections', rows, adjust: own && adjust, label: rows.length === 1 ? `Durchsicht ${names}` : `Durchsicht für ${rows.length} Völker` },
        ...moves.flatMap((m) => chosen.filter((c) => Boolean(c[m.key]) !== m.on).map((c) => ({
          id: idFor(`${m.key}${c.id}`), kind: 'update' as const, table: 'colonies' as const, key: c.id, values: { [m.key]: m.on, [SINCE[m.key]]: m.on ? f.date : null }, label: `${INSERTS[m.key]} ${m.on ? 'eingelegt' : 'entfernt'}, ${c.name}`,
        }))),
        ...(dose ? [{ id: idFor('behandlung'), kind: 'insert' as const, table: 'mite_treatments' as const, rows: chosen.map((c) => ({ id: idFor(`b${c.id}`), colony_id: c.id, kind: acid, ...dose })), label: `Behandlung für ${chosen.length === 1 ? names : `${chosen.length} Völker`}` }] : []),
        ...(f.days ? [remindOp(f.days, chosen.length === 1 ? f.remind : `${f.remind}: ${names}`.slice(0, 200), f.date, chosen.length === 1 ? chosen[0].id : null)] : []),
      ])
      toast(result === 'queued' ? QUEUED : rows.length === 1 ? 'Durchsicht gespeichert' : `${rows.length} Durchsichten gespeichert`)
      navigate('/voelker')
    }, true)
  }
  return (
    <form onSubmit={save} className="grid gap-5">
      <Card className="grid gap-4">
        <h2 className="text-xl font-extrabold">Welche Völker?</h2>
        {groupByApiary(colonies, apiaries).map((g) => <PickMany key={g.id} title={g.name} items={g.list} picked={picked} onChange={setPicked} />)}
      </Card>

      <Card className="grid gap-4">
        <h2 className="text-xl font-extrabold">Gilt für alle</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="Datum" type="date" required value={f.date} onChange={set('date')} />
          <TextField label="Wetter" placeholder="z. B. sonnig, 18 °C" value={f.weather} onChange={set('weather')} />
          <TextField label="Maßnahmen" maxLength={5000} value={f.actions} onChange={set('actions')} />
        </div>
        {own && (
          <div className="grid grid-cols-2 gap-4">
            {(Object.keys(INSERTS) as Insert[]).map((k) => <Select key={k} label={INSERTS[k]} options={{ in: 'Einlegen', out: 'Herausnehmen' }} empty="Unverändert" value={inserts[k]} onChange={(v) => setInserts({ ...inserts, [k]: v })} />)}
          </div>
        )}
        <Select label="Varroa-Behandlung" options={Object.fromEntries(Object.entries(ACIDS).map(([k, a]) => [k, a.name]))} empty="Keine" value={acid} onChange={(v) => { setAcid(v as Acid | ''); treatment.setF((old) => ({ ...old, product: '', other: '', method: '' })) }} />
        {acid && <div className="grid gap-4 rounded-2xl p-3 ring-1 ring-honey-300"><TreatmentFields kind={acid} f={treatment.f} set={treatment.set} start={false} /></div>}
        <ChangeRows rows={changes} setRows={setChanges} />
        {changes.length > 0 && <p className="text-sm text-ink-soft">Die Mengen gelten je Volk.</p>}
        {own && changes.some((r) => r.item === 'zargen' || r.item === 'honigraeume') && <Check label="Zargen und Honigräume bei den Völkern gleich anpassen" checked={adjust} onChange={setAdjust} />}
        {own && <RemindField days={f.days} title={f.remind} onDays={set('days')} onTitle={set('remind')} />}
      </Card>

      {chosen.length > 0 && <h2 className="text-2xl font-extrabold">Einzeln, wenn nötig</h2>}
      {chosen.map((c) => {
        const x = each[c.id] ?? EMPTY
        return (
          <section key={c.id} className={cx('min-w-0 overflow-hidden rounded-2xl ring-2', colonyKind(c).tile)}>
            <div className={cx('flex flex-wrap items-baseline justify-between gap-x-3 px-4 py-2 sm:px-5', colonyKind(c).band)}>
              <h3 className="min-w-0 text-xl font-extrabold [overflow-wrap:anywhere]">{c.name}</h3>
              <span className="font-bold">{colonyKind(c).label}</span>
            </div>
            <div className="grid gap-3 p-4 sm:p-5">
            <div className="flex gap-2">
              <Toggle on={x.queen} onClick={() => patch(c.id, { queen: !x.queen })}>Königin</Toggle>
              <Toggle on={x.eggs} onClick={() => patch(c.id, { eggs: !x.eggs })}>Stifte</Toggle>
              <Toggle on={x.brood} onClick={() => patch(c.id, { brood: !x.brood })}>Brut</Toggle>
            </div>
            <div className="flex gap-2" role="group" aria-label="Volksstärke">
              {Object.entries(STRENGTH).map(([k, l]) => <Toggle key={k} on={x.strength === k} onClick={() => patch(c.id, { strength: x.strength === k ? '' : k })}>{l}</Toggle>)}
            </div>
            <TextField label="Futtervorrat" decimal suffix="kg" value={x.food} onChange={(food) => patch(c.id, { food })} />
            <TextArea label="Notiz" rows={2} value={x.notes} onChange={(notes) => patch(c.id, { notes })} />
            </div>
          </section>
        )
      })}
      {error && <ErrorBox text={error} />}
      <Button type="submit" full busy={busy} disabled={!chosen.length}>{chosen.length ? `Für ${chosen.length === 1 ? 'ein Volk' : `${chosen.length} Völker`} speichern` : 'Zuerst Völker auswählen'}</Button>
    </form>
  )
}
