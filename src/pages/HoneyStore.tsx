import { useRef, useState } from 'react'
import type { ChangeEvent, FocusEvent, ReactNode } from 'react'
import { LuDownload, LuFileText, LuLockKeyhole, LuMinus, LuPlus, LuShare2 } from 'react-icons/lu'
import { useMe } from '../lib/auth'
import { q, useLoad } from '../lib/data'
import { downloadCsv } from '../lib/download'
import { fmtDate, fmtEuro, fmtKg, fmtNum, isoDay, numText, orNull, parseNum, requireNum, UserError } from '../lib/format'
import { deposit, fmtSize, honeyBook, jarsKg, jarWord, KINDS, loadStore, lotKg, PLACES, round, STATES, sum, waterLimit, withWaiting } from '../lib/honey'
import type { HoneyState, Jars, Lot, Sale, Store } from '../lib/honey'
import { QUEUED, saveOrQueue, useOnSynced, useSync } from '../lib/offline'
import { Link } from '../lib/router'
import { canShare, saveFile, shareFile } from '../lib/saveFile'
import { supabase } from '../lib/supabase'
import type { TableDoc } from '../lib/tablePdf'
import { Page } from '../components/Layout'
import { Badge, Button, Card, confirmAction, cx, Empty, ErrorBox, FormModal, Loaded, Loading, Modal, Select, Tabs, TextArea, TextField, toast, useAction, useForm } from '../components/ui'
import { PrivateNote } from './Shopping'

export interface HarvestInfo { kg: number; type: string; water: number | null; date: string }
type Tab = 'lager' | 'glaeser' | 'einnahmen'
type Dialog = { kind: 'lot'; lot?: Lot } | { kind: 'fill'; lot: Lot } | { kind: 'jars'; jars?: Jars } | { kind: 'sell' | 'other' } | { kind: 'sale'; sale: Sale } | null
const euroText = (n: number | undefined) => (n === undefined ? '' : n.toFixed(2).replace('.', ','))
const Beta = () => <Badge tone="hive">Beta</Badge>
const byType = (a: { honey_type: string; harvest_year: number }, b: { honey_type: string; harvest_year: number }) => b.harvest_year - a.harvest_year || a.honey_type.localeCompare(b.honey_type, 'de')

/** Hat die Person schon bestätigt, dass ihr Honiglager privat ist? Der Zeitpunkt steht am Konto, gilt also auf allen Geräten. */
function usePrivacyKnown() {
  const { me } = useMe()
  const known = useLoad(async () => Boolean((await supabase.auth.getSession()).data.session?.user.user_metadata?.honiglager_am), [me.id])
  const [now, setNow] = useState(false)
  const { busy, error, run } = useAction()
  const confirm = () => run(async () => { await q(supabase.auth.updateUser({ data: { honiglager_am: new Date().toISOString() } })); setNow(true) }, true)
  return { known: now || known.data, busy, error, confirm }
}
function PrivacyText() {
  return (
    <>
      <p className="text-lg font-bold">Was du hier einträgst, siehst in der App nur du.</p>
      <ul className="my-3 grid list-disc gap-1.5 pl-5">
        <li>Andere Mitglieder sehen es nicht.</li>
        <li>Die Admins deines Vereins sehen es nicht.</li>
        <li>Auch die Global Admins der App sehen es nicht.</li>
      </ul>
      <p className="text-ink-soft">Nur der Betreiber kommt für Wartung und Fehlersuche technisch an die Datenbank. Mehr dazu steht in der <Link to="/datenschutz" className="font-bold text-ink underline decoration-honey-500 underline-offset-4">Datenschutzerklärung</Link>.</p>
    </>
  )
}
const KNOWN = 'Ich weiß Bescheid'

/** Beim ersten Öffnen bestätigt jeder einmal, wer die Daten sehen kann */
export function HoneyStore() {
  const { known, busy, error, confirm } = usePrivacyKnown()
  if (known) return <StoreView />
  return (
    <Page title="Honiglager" action={<Beta />}>
      {known === null ? <Loading /> : (
        <Card>
          <div className="mb-3 flex items-center gap-3"><LuLockKeyhole className="size-8 shrink-0 text-leaf" aria-hidden /><h2 className="text-2xl font-extrabold">Dein Honiglager ist privat</h2></div>
          <PrivacyText />
          {error && <div className="mt-4"><ErrorBox text={error} /></div>}
          <Button full className="mt-5" busy={busy} onClick={confirm}>{KNOWN}</Button>
        </Card>
      )}
    </Page>
  )
}

/** Frage nach einer Ernte, ob der Honig ins Lager soll. Wer das Lager noch nicht kennt, bestätigt zuerst den Hinweis. */
export function HarvestToStore({ harvest, onClose }: { harvest: HarvestInfo; onClose: () => void }) {
  const { known, busy, error, confirm } = usePrivacyKnown()
  if (known === null) return null
  if (known) return <LotForm harvest={harvest} onClose={onClose} />
  return (
    <Modal title="Ins Honiglager buchen?" onClose={onClose}>
      <p className="mb-3">Deine Ernte über <b>{fmtKg(harvest.kg)}</b> ist gespeichert. Du kannst den Honig auch in dein Honiglager buchen.</p>
      <PrivacyText />
      {error && <div className="mt-4"><ErrorBox text={error} /></div>}
      <div className="mt-5 flex gap-3"><Button variant="ghost" onClick={onClose} disabled={busy}>Nein, danke</Button><Button className="flex-1" busy={busy} onClick={confirm}>{KNOWN}</Button></div>
    </Modal>
  )
}

/** Honiglager: Gebinde, Gläser, Ausbuchungen und Einnahmen. Nur für die Person selbst. */
function StoreView() {
  const { me } = useMe()
  const loaded = useLoad(() => loadStore(me.id), [me.id])
  useOnSynced(loaded.reload)
  const { ops } = useSync()
  const state = { ...loaded, data: loaded.data && withWaiting(loaded.data, ops) }
  const [tab, setTab] = useState<Tab>('lager')
  const [dialog, setDialog] = useState<Dialog>(null)
  const close = () => setDialog(null)
  const done = loaded.reload
  return (
    <Page title="Honiglager" action={<Beta />}>
      <Tabs label="Bereich" tabs={{ lager: 'Lager', glaeser: 'Gläser', einnahmen: 'Einnahmen' }} value={tab} onChange={setTab} />
      <Loaded state={state} text="Honiglager wird geladen …">
        {(s) => (tab === 'lager' ? <Lots store={s} open={setDialog} /> : tab === 'glaeser' ? <JarList store={s} open={setDialog} /> : <Income store={s} open={setDialog} />)}
      </Loaded>
      {dialog?.kind === 'lot' && <LotForm lot={dialog.lot} onClose={close} onSaved={done} />}
      {dialog?.kind === 'fill' && <FillForm lot={dialog.lot} jars={state.data?.jars ?? []} onClose={close} onSaved={() => { done(); setTab('glaeser') }} />}
      {dialog?.kind === 'jars' && (dialog.jars ? <JarsEdit jars={dialog.jars} onClose={close} onSaved={done} /> : <JarsNew onClose={close} onSaved={done} />)}
      {(dialog?.kind === 'sell' || dialog?.kind === 'other') && <SellForm sale={dialog.kind === 'sell'} jars={state.data?.jars.filter((j) => j.stock > 0) ?? []} onClose={close} onSaved={done} />}
      {dialog?.kind === 'sale' && <SaleDetail sale={dialog.sale} onClose={close} onSaved={done} />}
    </Page>
  )
}

const Figure = ({ value, label }: { value: string; label: string }) => <div className="min-w-0"><p className="text-2xl font-black leading-tight [overflow-wrap:anywhere]">{value}</p><p className="text-ink-soft">{label}</p></div>

// ------------------------------------------------------------ Lager
function Lots({ store, open }: { store: Store; open: (d: Dialog) => void }) {
  const lots = store.lots.filter((l) => l.containers > 0).sort(byType), inLots = sum(lots, lotKg)
  const jars = sum(store.jars, (j) => j.stock), inJars = sum(store.jars, jarsKg), count = sum(lots, (l) => l.containers)
  return (
    <>
      <Card>
        <p className="text-ink-soft">Gesamter Bestand</p>
        <p className="text-4xl font-black leading-tight">{fmtKg(inLots + inJars)}</p>
        <div className="mt-3 grid grid-cols-2 gap-3 border-t border-honey-200 pt-3">
          <Figure value={fmtKg(inLots)} label={`in ${count} ${count === 1 ? 'Gebinde' : 'Gebinden'}`} />
          <Figure value={fmtKg(inJars)} label={`in ${jars} ${jars === 1 ? 'Glas' : 'Gläsern'}`} />
        </div>
      </Card>
      <Button full onClick={() => open({ kind: 'lot' })}><LuPlus className="size-5" /> Honig einlagern</Button>
      {lots.length ? <div className="grid gap-3 md:grid-cols-2">{lots.map((l) => <LotCard key={l.id} lot={l} open={open} />)}</div>
        : <Empty title="Noch keine Gebinde" text="Trage ein, was in Eimern oder Hobbocks lagert. Nach einer Ernte fragt dich die App auch von selbst." />}
      <PrivateNote>Nur du siehst dein Honiglager und deine Einnahmen. Auch Admins haben keinen Zugriff.</PrivateNote>
    </>
  )
}
function LotCard({ lot: l, open }: { lot: Lot; open: (d: Dialog) => void }) {
  const wet = l.water_content !== null && l.water_content > waterLimit(l.honey_type)
  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0"><h2 className="text-xl font-extrabold leading-tight [overflow-wrap:anywhere]">{l.honey_type}</h2><p className="text-ink-soft">Ernte {l.harvest_year}</p></div>
        <p className="shrink-0 text-2xl font-black">{fmtKg(lotKg(l))}</p>
      </div>
      <p className="mt-1 font-bold">{l.containers} Gebinde zu {fmtKg(l.kg_each)}</p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        <Badge>{STATES[l.state]}</Badge>
        {l.water_content !== null && <Badge tone={wet ? 'alarm' : 'green'}>Wasser {fmtNum(l.water_content, 1)} %{wet && `, über ${fmtNum(waterLimit(l.honey_type), 1)} %`}</Badge>}
        {l.rest_of && <Badge tone="grey">Rest vom Abfüllen</Badge>}
      </div>
      {l.note && <p className="mt-2 whitespace-pre-line text-ink-soft [overflow-wrap:anywhere]">{l.note}</p>}
      <div className="mt-3 flex gap-2">
        <Button className="flex-1 px-2!" onClick={() => open({ kind: 'fill', lot: l })}>In Gläser abfüllen</Button>
        <Button variant="soft" className="px-3!" onClick={() => open({ kind: 'lot', lot: l })}>Ändern</Button>
      </div>
    </Card>
  )
}

/** Einlagern oder ändern. Mit harvest fragt die App nach einer Ernte, ob der Honig ins Lager soll. */
function LotForm({ lot, harvest, onClose, onSaved }: { lot?: Lot; harvest?: HarvestInfo; onClose: () => void; onSaved?: () => void }) {
  const { f, set } = useForm({
    type: lot?.honey_type ?? harvest?.type ?? '', count: numText(lot?.containers ?? 1), kg: numText(lot?.kg_each ?? harvest?.kg), water: numText(lot?.water_content ?? harvest?.water),
    year: String(lot?.harvest_year ?? (harvest?.date ?? isoDay()).slice(0, 4)), state: lot?.state ?? ('fluessig' as HoneyState), on: lot?.stored_on ?? isoDay(), note: lot?.note ?? '',
  })
  const draft = useRef(crypto.randomUUID())
  const { run } = useAction()
  const kg = quiet(() => round((parseNum(f.count, 'Anzahl', { int: true }) ?? 0) * (parseNum(f.kg, 'kg') ?? 0)))
  const save = async () => {
    const row = {
      honey_type: f.type.trim(), harvest_year: requireNum(f.year, 'Erntejahr', { min: 2000, max: 2100, int: true }), containers: requireNum(f.count, 'Anzahl Gebinde', { min: lot ? 0 : 1, max: 1000, int: true }),
      kg_each: requireNum(f.kg, 'kg je Gebinde', { min: 0.001, max: 5000 }), water_content: parseNum(f.water, 'Wassergehalt', { min: 5, max: 40 }), state: f.state, stored_on: f.on, note: orNull(f.note),
    }
    if (!row.honey_type) throw new UserError('Bitte gib die Sorte an.')
    let result: 'sent' | 'queued' = 'sent'
    if (lot) await q(supabase.from('honey_lots').update(row).eq('id', lot.id))
    else result = await saveOrQueue([{ id: draft.current, kind: 'insert', table: 'honey_lots', rows: [{ id: draft.current, ...row }], label: `Honiglager: ${row.honey_type}, ${fmtKg(round(row.containers * row.kg_each))}` }])
    toast(result === 'queued' ? QUEUED : lot ? 'Gespeichert' : `${fmtKg(round(row.containers * row.kg_each))} im Honiglager`)
    onSaved?.()
  }
  const remove = async () => {
    if (!(await confirmAction('Gebinde löschen?', `${lot!.honey_type}, ${fmtKg(lotKg(lot!))}, wird aus dem Lager entfernt. Schon abgefüllte Gläser bleiben.`))) return
    if (await run(() => q(supabase.from('honey_lots').delete().eq('id', lot!.id)))) { toast('Gebinde gelöscht'); onSaved?.(); onClose() }
  }
  return (
    <FormModal title={harvest ? 'Ins Honiglager buchen?' : lot ? 'Gebinde ändern' : 'Honig einlagern'} submit={lot ? 'Speichern' : 'Einlagern'} cancel={harvest ? 'Nein, danke' : undefined} onSave={save} onClose={onClose}>
      {harvest && <p>Deine Ernte über <b>{fmtKg(harvest.kg)}</b> ist gespeichert. Soll der Honig auch ins Honiglager? Dann gib an, auf wie viele Gebinde er verteilt ist.</p>}
      <TextField label="Sorte" required maxLength={100} placeholder="z. B. Frühtracht" value={f.type} onChange={set('type')} />
      <div className="grid grid-cols-2 gap-4">
        <TextField label="Anzahl Gebinde" decimal value={f.count} onChange={set('count')} />
        <TextField label="kg je Gebinde" decimal value={f.kg} onChange={set('kg')} />
      </div>
      {kg ? <p className="rounded-xl bg-honey-100 px-4 py-3">Zusammen <b>{fmtKg(kg)}</b>{harvest && kg !== harvest.kg && `, geerntet hast du ${fmtKg(harvest.kg)}`}</p> : null}
      <div className="grid grid-cols-2 gap-4">
        <TextField label="Wassergehalt" decimal suffix="%" value={f.water} onChange={set('water')} />
        <TextField label="Erntejahr" decimal value={f.year} onChange={set('year')} />
      </div>
      <Pick label="Zustand" options={STATES} value={f.state} onChange={set('state')} />
      <TextField label="Eingelagert am" type="date" required value={f.on} onChange={set('on')} />
      <TextArea label="Notiz" rows={2} maxLength={1000} value={f.note} onChange={set('note')} />
      {lot && <Button variant="ghost" onClick={remove}>Gebinde löschen</Button>}
    </FormModal>
  )
}

const quiet = <T,>(work: () => T): T | null => { try { return work() } catch { return null } }

function Pick<K extends string>({ label, options, value, onChange }: { label: string; options: Record<K, string>; value: K; onChange: (v: K) => void }) {
  return (
    <div role="group" aria-label={label} className="min-w-0">
      <p className="mb-1 font-bold">{label}</p>
      <div className="flex flex-wrap gap-2">
        {(Object.entries(options) as [K, string][]).map(([k, l]) => (
          <button key={k} type="button" aria-pressed={k === value} onClick={() => onChange(k)}
            className={cx('min-h-12 flex-auto rounded-xl border-2 px-3 font-bold', k === value ? 'border-ink bg-honey-400' : 'border-honey-200 bg-white hover:border-honey-400')}>{l}</button>
        ))}
      </div>
    </div>
  )
}

/** Anzahl mit großen Knöpfen, dazwischen lässt sie sich auch eintippen */
function Stepper({ name, value, max, onChange, small }: { name: string; value: number; max: number; onChange: (n: number) => void; small?: boolean }) {
  const to = (n: number) => onChange(Math.max(0, Math.min(max, n)))
  return (
    <div className="flex items-center gap-1.5">
      <Button variant="soft" className="px-0!" label={`${name}: eins weniger`} disabled={value <= 0} onClick={() => to(value - 1)}><LuMinus className="size-5" /></Button>
      <input aria-label={name} inputMode="numeric" value={String(value)} onFocus={(e: FocusEvent<HTMLInputElement>) => e.target.select()} onChange={(e: ChangeEvent<HTMLInputElement>) => to(Number(e.target.value.replace(/\D/g, '')) || 0)}
        className={cx('min-h-12 min-w-0 rounded-xl border-2 border-honey-200 bg-white text-center text-lg font-extrabold', small ? 'w-13' : 'w-0 flex-1')} />
      <Button variant="soft" className="px-0!" label={`${name}: eins mehr`} disabled={value >= max} onClick={() => to(value + 1)}><LuPlus className="size-5" /></Button>
    </div>
  )
}
const Labeled = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => <div className="min-w-0"><p className="mb-1 font-bold">{label}</p>{children}{hint && <p className="mt-1 text-sm text-ink-soft">{hint}</p>}</div>

const SIZES = { g500: '500 g', g250: '250 g', g30: '30 g', andere: 'Andere' }
type Size = keyof typeof SIZES

function FillForm({ lot, jars, onClose, onSaved }: { lot: Lot; jars: Jars[]; onClose: () => void; onSaved: () => void }) {
  const last = (g: number) => jars.filter((j) => j.honey_type === lot.honey_type && j.jar_g === g).sort((a, b) => b.filled_on.localeCompare(a.filled_on))[0]?.price
  const lastDeposit = (g: number) => jars.filter((j) => j.jar_g === g).sort((a, b) => b.filled_on.localeCompare(a.filled_on)).map(deposit)[0]
  const [size, setSize] = useState<Size>('g500')
  const { f, set } = useForm({ grams: '', price: euroText(last(500)), deposit: euroText(lastDeposit(500)), before: '', on: isoDay() })
  const [count, setCount] = useState(1)
  const [typed, setTyped] = useState<number | null>(null)
  const [rest, setRest] = useState<'verlust' | 'lager'>('verlust')
  const draft = useRef(crypto.randomUUID())
  const grams = size === 'andere' ? quiet(() => parseNum(f.grams, 'Glasgröße', { min: 1, max: 20000, int: true })) ?? 0 : Number(size.slice(1))
  const kg = round(count * lot.kg_each), most = grams ? Math.min(10000, Math.floor(round((kg * 1000) / grams, 6))) : 0
  const n = Math.min(typed ?? most, most), left = round(kg - (n * grams) / 1000)
  const save = async () => {
    if (!grams) throw new UserError('Bitte gib die Glasgröße in Gramm an.')
    if (!count || !n) throw new UserError('Bitte gib an, wie viele Gläser du abfüllst.')
    await q(supabase.rpc('fill_honey', { _id: draft.current, _lot: lot.id, _containers: count, _jar_g: grams, _jars: n, _price: parseNum(f.price, 'Verkaufspreis', { max: 10000 }) ?? 0, _best_before: orNull(f.before), _on: f.on || isoDay(), _keep_rest: rest === 'lager', _deposit: parseDeposit(f.deposit) }))
    toast(`${n} ${jarWord(n)} abgefüllt`)
    onSaved()
  }
  return (
    <FormModal title="In Gläser abfüllen" submit={n ? `${n} ${jarWord(n)} abfüllen` : 'Abfüllen'} onSave={save} onClose={onClose}>
      <p className="text-ink-soft"><b className="block text-lg text-ink [overflow-wrap:anywhere]">{lot.honey_type} {lot.harvest_year}</b>{lot.containers} Gebinde zu {fmtKg(lot.kg_each)} im Lager</p>
      <Labeled label="Gebinde, die du leerst"><Stepper name="Gebinde" value={count} max={lot.containers} onChange={(v) => { setCount(v); setTyped(null) }} /></Labeled>
      <Pick label="Glasgröße" options={SIZES} value={size} onChange={(v) => { setSize(v); setTyped(null); if (v !== 'andere') { set('price')(euroText(last(Number(v.slice(1))))); set('deposit')(euroText(lastDeposit(Number(v.slice(1))))) } }} />
      {size === 'andere' && <TextField label="Füllmenge je Glas" decimal required suffix="g" value={f.grams} onChange={(v) => { set('grams')(v); setTyped(null) }} />}
      <Labeled label="Abgefüllte Gläser" hint={grams ? `${fmtKg(round((n * grams) / 1000))} in Gläsern${left > 0 ? `, ${fmtKg(left)} Rest` : ', kein Rest'}` : undefined}><Stepper name="Gläser" value={n} max={most} onChange={setTyped} /></Labeled>
      {left > 0 && n > 0 && <Pick label="Was passiert mit dem Rest?" options={{ verlust: 'Verlust', lager: 'Zurück ins Lager' }} value={rest} onChange={setRest} />}
      <PriceFields price={f.price} deposit={f.deposit} onPrice={set('price')} onDeposit={set('deposit')} />
      <div className="grid grid-cols-2 gap-4">
        <TextField label="Abgefüllt am" type="date" value={f.on} onChange={set('on')} />
        <TextField label="Haltbar bis" type="date" value={f.before} onChange={set('before')} />
      </div>
    </FormModal>
  )
}

// ------------------------------------------------------------ Gläser
function JarList({ store, open }: { store: Store; open: (d: Dialog) => void }) {
  const jars = store.jars.filter((j) => j.stock > 0).sort((a, b) => byType(a, b) || b.jar_g - a.jar_g || (a.best_before ?? '9').localeCompare(b.best_before ?? '9'))
  const n = sum(jars, (j) => j.stock)
  return (
    <>
      {jars.length > 0 && (
        <>
          <Card><div className="grid grid-cols-2 gap-3"><Figure value={fmtNum(n)} label={`${jarWord(n)}, ${fmtKg(sum(jars, jarsKg))}`} /><Figure value={fmtEuro(sum(jars, (j) => j.stock * j.price))} label="Verkaufswert" /></div></Card>
          <div className="grid grid-cols-[2fr_3fr] gap-3"><Button className="px-2!" onClick={() => open({ kind: 'sell' })}>Verkaufen</Button><Button variant="soft" className="px-2!" onClick={() => open({ kind: 'other' })}>Anders ausbuchen</Button></div>
        </>
      )}
      {jars.length ? (
        <div className="grid gap-3 md:grid-cols-2">
          {jars.map((j) => (
            <Card key={j.id} className="py-3!">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-xl font-extrabold leading-tight [overflow-wrap:anywhere]">{j.honey_type} {j.harvest_year}</h2>
                  <p className="text-ink-soft">{fmtSize(j.jar_g)}, {j.price > 0 ? <><b className="text-ink">{fmtEuro(j.price)}</b> je Glas</> : 'noch kein Preis'}{deposit(j) > 0 && `, dazu ${fmtEuro(deposit(j))} Pfand`}</p>
                  {j.best_before && <p className="text-sm text-ink-soft">haltbar bis {fmtDate(j.best_before)}</p>}
                </div>
                <p className="shrink-0 text-right"><b className="block text-3xl font-black leading-none">{j.stock}</b><span className="text-sm text-ink-soft">{jarWord(j.stock)}</span></p>
              </div>
              <Button variant="soft" className="mt-2" onClick={() => open({ kind: 'jars', jars: j })}>Preis und Pfand ändern</Button>
            </Card>
          ))}
        </div>
      ) : <Empty title="Noch keine Gläser" text="Fülle unter „Lager“ Honig ab, oder trage Gläser ein, die schon fertig im Regal stehen." />}
      <Button variant="soft" full onClick={() => open({ kind: 'jars' })}><LuPlus className="size-5" /> Schon abgefüllte Gläser eintragen</Button>
    </>
  )
}

const parseDeposit = (text: string) => parseNum(text, 'Pfand', { max: 100 }) ?? 0
const PriceFields = ({ price, deposit, onPrice, onDeposit }: { price: string; deposit: string; onPrice: (v: string) => void; onDeposit: (v: string) => void }) => (
  <div className="grid grid-cols-2 gap-4"><TextField label="Preis je Glas" decimal suffix="€" hint="ohne Pfand" value={price} onChange={onPrice} /><TextField label="Pfand je Glas" decimal suffix="€" hint="leer: kein Pfand" value={deposit} onChange={onDeposit} /></div>
)

function JarsNew({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [size, setSize] = useState<Size>('g500')
  const { f, set } = useForm({ type: '', year: isoDay().slice(0, 4), grams: '', count: '', price: '', deposit: '', water: '', before: '' })
  const draft = useRef(crypto.randomUUID())
  const save = async () => {
    if (!f.type.trim()) throw new UserError('Bitte gib die Sorte an.')
    await q(supabase.from('honey_jars').upsert([{
      id: draft.current, honey_type: f.type.trim(), harvest_year: requireNum(f.year, 'Erntejahr', { min: 2000, max: 2100, int: true }), water_content: parseNum(f.water, 'Wassergehalt', { min: 5, max: 40 }),
      jar_g: size === 'andere' ? requireNum(f.grams, 'Füllmenge', { min: 1, max: 20000, int: true }) : Number(size.slice(1)), filled: requireNum(f.count, 'Anzahl Gläser', { min: 1, max: 10000, int: true }),
      price: parseNum(f.price, 'Verkaufspreis', { max: 10000 }) ?? 0, deposit: parseDeposit(f.deposit), best_before: orNull(f.before),
    }], { onConflict: 'id', ignoreDuplicates: true }))
    toast('Gläser eingetragen')
    onSaved()
  }
  return (
    <FormModal title="Gläser eintragen" onSave={save} onClose={onClose}>
      <p className="text-ink-soft">Für Gläser, die du schon vor dem Honiglager abgefüllt hast. Von den Gebinden wird nichts abgezogen.</p>
      <TextField label="Sorte" required maxLength={100} value={f.type} onChange={set('type')} />
      <Pick label="Glasgröße" options={SIZES} value={size} onChange={setSize} />
      {size === 'andere' && <TextField label="Füllmenge je Glas" decimal required suffix="g" value={f.grams} onChange={set('grams')} />}
      <TextField label="Anzahl Gläser" decimal value={f.count} onChange={set('count')} />
      <PriceFields price={f.price} deposit={f.deposit} onPrice={set('price')} onDeposit={set('deposit')} />
      <div className="grid grid-cols-2 gap-4"><TextField label="Erntejahr" decimal value={f.year} onChange={set('year')} /><TextField label="Wassergehalt" decimal suffix="%" value={f.water} onChange={set('water')} /></div>
      <TextField label="Haltbar bis" type="date" value={f.before} onChange={set('before')} />
    </FormModal>
  )
}

function JarsEdit({ jars: j, onClose, onSaved }: { jars: Jars; onClose: () => void; onSaved: () => void }) {
  const { f, set } = useForm({ price: euroText(j.price), deposit: euroText(deposit(j)), before: j.best_before ?? '' })
  const { run } = useAction()
  const save = async () => {
    await q(supabase.from('honey_jars').update({ price: parseNum(f.price, 'Verkaufspreis', { max: 10000 }) ?? 0, deposit: parseDeposit(f.deposit), best_before: orNull(f.before) }).eq('id', j.id))
    toast('Gespeichert'); onSaved()
  }
  const undo = async () => {
    if (!(await confirmAction(j.lot_id ? 'Abfüllung zurücknehmen?' : 'Gläser löschen?', j.lot_id ? 'Die Gläser verschwinden, und der Honig steht wieder als Gebinde im Lager.' : `${j.stock} ${jarWord(j.stock)} verschwinden aus dem Lager.`, j.lot_id ? 'Zurücknehmen' : 'Löschen'))) return
    if (await run(() => q(supabase.rpc('undo_fill', { _id: j.id })))) { toast(j.lot_id ? 'Abfüllung zurückgenommen' : 'Gläser gelöscht'); onSaved(); onClose() }
  }
  return (
    <FormModal title={`${j.honey_type}, ${fmtSize(j.jar_g)}`} onSave={save} onClose={onClose}>
      <PriceFields price={f.price} deposit={f.deposit} onPrice={set('price')} onDeposit={set('deposit')} />
      <p className="text-sm text-ink-soft">Beides gilt für künftige Verkäufe.</p>
      <TextField label="Haltbar bis" type="date" value={f.before} onChange={set('before')} />
      <p className="text-ink-soft">Abgefüllt am {fmtDate(j.filled_on)}: {j.filled} {jarWord(j.filled)}, noch da: {j.stock}</p>
      {j.stock === j.filled && <Button variant="ghost" onClick={undo}>{j.lot_id ? 'Abfüllung zurücknehmen' : 'Gläser löschen'}</Button>}
    </FormModal>
  )
}

function SellForm({ sale, jars, onClose, onSaved }: { sale: boolean; jars: Jars[]; onClose: () => void; onSaved: () => void }) {
  const [picked, setPicked] = useState<Record<string, number>>({})
  const [amount, setAmount] = useState<string | null>(null) // null: der ausgerechnete Betrag gilt
  const [place, setPlace] = useState('hof')
  const [pawn, setPawn] = useState<'mit' | 'ohne'>('mit')
  const [kind, setKind] = useState('verschenkt')
  const [on, setOn] = useState(isoDay())
  const draft = useRef(crypto.randomUUID())
  const chosen = jars.filter((j) => picked[j.id]), n = sum(chosen, (j) => picked[j.id]), listed = round(sum(chosen, (j) => picked[j.id] * j.price), 2)
  const hasPawn = sale && jars.some((j) => deposit(j) > 0), pfand = hasPawn && pawn === 'mit' ? round(sum(chosen, (j) => picked[j.id] * deposit(j)), 2) : 0
  const save = async () => {
    if (!n) throw new UserError('Bitte wähle aus, wie viele Gläser du ausbuchst.')
    const total = !sale ? 0 : amount === null ? round(listed + pfand, 2) : requireNum(amount, 'Eingenommen', { max: 1000000 })
    if (total < pfand) throw new UserError(`Der Betrag ist kleiner als das Pfand von ${fmtEuro(pfand)}. Wähle „Ohne Pfand“ oder prüfe den Betrag.`)
    const result = await saveOrQueue([{ id: draft.current, kind: 'sale', label: `${n} ${jarWord(n)} ${KINDS[sale ? 'verkauf' : kind]}${sale ? `, ${fmtEuro(total)}` : ''}`,
      args: { _id: draft.current, _kind: sale ? 'verkauf' : kind, _place: sale ? place : null, _on: on, _amount: round(total - pfand, 2), _items: chosen.map((j) => ({ id: j.id, quantity: picked[j.id] })), _deposit: pfand > 0 } }])
    toast(result === 'queued' ? QUEUED : sale ? `Verkauf über ${fmtEuro(total)} gebucht` : `${n} ${jarWord(n)} ausgebucht`)
    onSaved()
  }
  return (
    <FormModal title={sale ? 'Gläser verkaufen' : 'Anders ausbuchen'} submit={sale ? 'Verkauf buchen' : 'Ausbuchen'} onSave={save} onClose={onClose}>
      {!sale && <Pick label="Was ist mit den Gläsern?" options={{ verschenkt: 'Verschenkt', eigenbedarf: 'Selbst verbraucht', verlust: 'Kaputt oder verloren' } as Record<string, string>} value={kind} onChange={setKind} />}
      <ul className="border-t border-honey-200">
        {jars.map((j) => (
          <li key={j.id} className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b border-honey-200 py-2">
            <div className="min-w-32 flex-1">
              <b className="block leading-tight [overflow-wrap:anywhere]">{j.honey_type} {j.harvest_year}</b>
              <span className="block text-sm text-ink-soft">{fmtSize(j.jar_g)}{sale && j.price > 0 && `, ${fmtEuro(j.price)}`}{sale && deposit(j) > 0 && ` + ${fmtEuro(deposit(j))} Pfand`}, {j.stock} da{j.best_before && jars.some((x) => x !== j && x.honey_type === j.honey_type && x.harvest_year === j.harvest_year && x.jar_g === j.jar_g) && `, bis ${fmtDate(j.best_before)}`}</span>
            </div>
            <Stepper small name={`${j.honey_type} ${fmtSize(j.jar_g)}`} value={picked[j.id] ?? 0} max={j.stock} onChange={(v) => { setPicked((p) => ({ ...p, [j.id]: v })); setAmount(null) }} />
          </li>
        ))}
      </ul>
      {hasPawn && <Pick label="Pfand" options={{ mit: 'Mit Pfand', ohne: 'Ohne Pfand' }} value={pawn} onChange={(v) => { setPawn(v); setAmount(null) }} />}
      <div className="rounded-xl bg-honey-100 px-4 py-3" aria-live="polite">
        {pfand > 0 && <><p className="flex justify-between"><span>Honig</span><span>{fmtEuro(listed)}</span></p><p className="flex justify-between"><span>Pfand</span><span>{fmtEuro(pfand)}</span></p></>}
        <p className="flex items-center justify-between text-lg font-bold"><span>{n} {jarWord(n)}</span>{sale && <span className="text-2xl font-black">{fmtEuro(listed + pfand)}</span>}</p>
      </div>
      {sale && <TextField label="Tatsächlich eingenommen" decimal suffix="€" hint={`${pfand > 0 ? 'Zusammen mit dem Pfand. ' : ''}Ändere den Betrag, wenn du Rabatt gibst.`} value={amount ?? euroText(round(listed + pfand, 2))} onChange={setAmount} />}
      {sale && <Pick label="Wo" options={PLACES} value={place} onChange={setPlace} />}
      <TextField label="Datum" type="date" required value={on} onChange={setOn} />
    </FormModal>
  )
}

// ------------------------------------------------------------ Einnahmen
const cash = (s: Sale) => round(Number(s.amount) + deposit(s), 2)
const pieces = (s: Sale) => sum(s.items, (i) => i.quantity)
const saleTitle = (s: Sale) => `${pieces(s)} ${jarWord(pieces(s))} ${s.kind === 'verkauf' ? (s.place && s.place !== 'andere' ? { hof: 'ab Hof', markt: 'auf dem Markt', laden: 'im Laden' }[s.place] : 'verkauft') : KINDS[s.kind]}`

function Income({ store, open }: { store: Store; open: (d: Dialog) => void }) {
  const { me } = useMe()
  const years = [...new Set([isoDay().slice(0, 4), ...store.sales.map((s) => s.sold_on.slice(0, 4))])].sort().reverse()
  const [year, setYear] = useState(years[0])
  const [shown, setShown] = useState(20)
  const list = store.sales.filter((s) => s.sold_on.startsWith(year)).sort((a, b) => b.sold_on.localeCompare(a.sold_on) || b.created_at.localeCompare(a.created_at))
  const sold = list.filter((s) => s.kind === 'verkauf'), total = sum(sold, (s) => s.amount), pfand = sum(sold, deposit)
  const types = new Map<string, { n: number; amount: number }>()
  sold.flatMap((s) => s.items).forEach((i) => { const t = types.get(i.honey_type) ?? { n: 0, amount: 0 }; types.set(i.honey_type, { n: t.n + i.quantity, amount: t.amount + Number(i.amount) }) })
  const sorts = [...types].sort((a, b) => b[1].amount - a[1].amount), best = Math.max(1, ...sorts.map(([, t]) => t.amount))
  const owner = me.full_name || me.email
  const lines = [...list].reverse().flatMap((s) => s.items.map((i) => ({ s, i })))
  const incomeDoc = (): TableDoc => ({
    title: `Honigverkauf ${year}`, sub: [owner, 'Übersicht aus dem Honiglager, ersetzt keine Buchhaltung'],
    columns: [{ label: 'Datum', width: 13 }, { label: 'Sorte', width: 28 }, { label: 'Ernte', width: 9 }, { label: 'Glas', width: 11 }, { label: 'Anzahl', width: 10, right: true }, { label: 'Buchung', width: 24 }, { label: 'Honig', width: 13, right: true }, { label: 'Pfand', width: 12, right: true }],
    rows: lines.map(({ s, i }) => [fmtDate(s.sold_on), i.honey_type, String(i.harvest_year), fmtSize(i.jar_g), String(i.quantity), s.kind === 'verkauf' ? `Verkauf${s.place && s.place !== 'andere' ? `, ${PLACES[s.place]}` : ''}` : KINDS[s.kind], s.kind === 'verkauf' ? fmtEuro(i.amount) : '-', deposit(i) > 0 ? fmtEuro(deposit(i)) : '-']),
    total: ['Summe', '', '', '', String(sum(lines, ({ i }) => i.quantity)), '', fmtEuro(total), fmtEuro(pfand)],
  })
  const bookDoc = (): TableDoc => ({
    title: 'Honigbuch', sub: [owner],
    columns: [{ label: 'Sorte', width: 24 }, { label: 'Ernte', width: 8 }, { label: 'Eingelagert', width: 13 }, { label: 'Menge', width: 12, right: true }, { label: 'Wasser', width: 10, right: true }, { label: 'Abgefüllt', width: 13 }, { label: 'Glas', width: 9 }, { label: 'Anzahl', width: 9, right: true }, { label: 'Haltbar bis', width: 13 }],
    rows: honeyBook(store).map((r) => [r.type, String(r.year), r.again ? '' : r.stored ? fmtDate(r.stored) : '-', r.again ? '' : r.kg === null ? '-' : fmtKg(r.kg), r.water === null ? '-' : `${fmtNum(r.water, 1)} %`, r.jars ? fmtDate(r.jars.filled_on) : 'noch nicht', r.jars ? fmtSize(r.jars.jar_g) : '-', r.jars ? String(r.jars.filled) : '-', r.jars?.best_before ? fmtDate(r.jars.best_before) : '-']),
  })
  const csv = () => downloadCsv(`Honigverkauf_${year}.csv`, [['Datum', 'Buchung', 'Wo', 'Sorte', 'Erntejahr', 'Glas in g', 'Anzahl', 'Honig in Euro', 'Pfand in Euro'],
    ...lines.map(({ s, i }) => [fmtDate(s.sold_on), s.kind === 'verkauf' ? 'Verkauf' : KINDS[s.kind], s.place ? PLACES[s.place] : '', i.honey_type, i.harvest_year, i.jar_g, i.quantity, Number(i.amount), deposit(i)])])
  return (
    <>
      {years.length > 1 && <Select label="Jahr" options={years} value={year} onChange={(y) => { setYear(y); setShown(20) }} />}
      <Card>
        <p className="text-ink-soft">Einnahmen aus Honig {year}</p>
        <p className="text-4xl font-black leading-tight">{fmtEuro(total)}</p>
        <p className="text-ink-soft">{sum(sold, pieces)} {jarWord(sum(sold, pieces))} verkauft</p>
        {pfand > 0 && <p className="mt-2 rounded-xl bg-honey-100 px-3 py-2">Dazu <b>{fmtEuro(pfand)}</b> Pfand, zusammen <b>{fmtEuro(total + pfand)}</b></p>}
        {sorts.length > 0 && (
          <ul className="mt-3 grid gap-3 border-t border-honey-200 pt-3">
            {sorts.map(([name, t]) => (
              <li key={name}>
                <p className="flex justify-between gap-3"><span className="min-w-0 [overflow-wrap:anywhere]">{name} <span className="text-ink-soft">({t.n} {jarWord(t.n)})</span></span><b className="shrink-0">{fmtEuro(t.amount)}</b></p>
                <div className="mt-1 h-3 overflow-hidden rounded-full bg-honey-100" aria-hidden><div className="h-full rounded-full bg-honey-400" style={{ width: `${(t.amount / best) * 100}%` }} /></div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {list.length ? (
        <Card className="py-2!">
          <h2 className="pt-2 text-xl font-extrabold">Buchungen</h2>
          <ul>
            {list.slice(0, shown).map((s) => (
              <li key={s.id} className="border-b border-honey-200 last:border-0">
                <button type="button" onClick={() => open({ kind: 'sale', sale: s })} className="flex min-h-14 w-full items-center justify-between gap-3 rounded-xl py-2 text-left hover:bg-honey-50">
                  <span className="min-w-0"><b className="block leading-tight">{saleTitle(s)}</b><span className="text-sm text-ink-soft">{fmtDate(s.sold_on)}{deposit(s) > 0 && `, davon ${fmtEuro(deposit(s))} Pfand`}{s.waiting && ', wartet auf Empfang'}</span></span>
                  <span className={cx('shrink-0', s.kind === 'verkauf' ? 'font-extrabold' : 'text-ink-soft')}>{s.kind === 'verkauf' ? fmtEuro(cash(s)) : 'ohne Einnahme'}</span>
                </button>
              </li>
            ))}
          </ul>
          {list.length > shown && <Button variant="ghost" full onClick={() => setShown(shown + 50)}>Mehr anzeigen</Button>}
        </Card>
      ) : <Empty title="Noch keine Buchung" text="Sobald du unter „Gläser“ etwas verkaufst, stehen hier deine Einnahmen." />}
      {list.length > 0 && <><PdfButton label={`Verkäufe ${year} als PDF`} name={`Honigverkauf_${year}`} doc={incomeDoc} /><Button variant="soft" full onClick={csv}><LuDownload className="size-5" /> Als Tabelle für Excel</Button></>}
      {(store.lots.length > 0 || store.jars.length > 0) && <PdfButton label="Honigbuch als PDF" name="Honigbuch" doc={bookDoc} />}
      <p className="text-ink-soft">Die Übersicht hilft dir beim Überblick. Sie ersetzt keine Buchhaltung fürs Finanzamt.</p>
    </>
  )
}

function PdfButton({ label, name, doc }: { label: string; name: string; doc: () => TableDoc }) {
  const { busy, run } = useAction()
  const [file, setFile] = useState<{ name: string; blob: Blob } | null>(null)
  const make = () => run(async () => {
    const { buildTablePdf } = await import('../lib/tablePdf')
    const made = { name: `${name}.pdf`, blob: new Blob([(await buildTablePdf(doc())) as BlobPart], { type: 'application/pdf' }) }
    setFile(made)
    if (!canShare(made.name, made.blob)) await saveFile(made.name, made.blob)
  })
  return (
    <div className="grid gap-2">
      <Button variant="soft" full busy={busy} onClick={make}><LuFileText className="size-5" /> {label}</Button>
      {file && canShare(file.name, file.blob) && <div className="flex flex-wrap gap-2"><Button onClick={() => run(() => shareFile(file.name, file.blob))}><LuShare2 className="size-5" /> PDF teilen</Button><Button variant="soft" onClick={() => run(async () => saveFile(file.name, file.blob))}><LuDownload className="size-5" /> PDF speichern</Button></div>}
    </div>
  )
}

function SaleDetail({ sale: s, onClose, onSaved }: { sale: Sale; onClose: () => void; onSaved: () => void }) {
  const { busy, run } = useAction()
  const undo = async () => {
    if (!(await confirmAction('Buchung zurücknehmen?', 'Die Gläser stehen danach wieder im Lager, die Einnahme entfällt.', 'Zurücknehmen'))) return
    if (await run(() => q(supabase.rpc('undo_sale', { _id: s.id })))) { toast('Buchung zurückgenommen'); onSaved(); onClose() }
  }
  return (
    <Modal title={saleTitle(s)} onClose={onClose}>
      <p className="text-ink-soft">{fmtDate(s.sold_on)}</p>
      <ul className="my-2">
        {s.items.map((i) => <li key={i.id} className="flex justify-between gap-3 border-b border-honey-200 py-2"><span className="min-w-0 [overflow-wrap:anywhere]">{i.quantity} × {i.honey_type} {i.harvest_year}, {fmtSize(i.jar_g)}</span>{s.kind === 'verkauf' && <b className="shrink-0">{fmtEuro(i.amount)}</b>}</li>)}
      </ul>
      {deposit(s) > 0 && <p className="flex justify-between py-1"><span>Pfand</span><b>{fmtEuro(deposit(s))}</b></p>}
      {s.kind === 'verkauf' && <p className="mb-4 flex justify-between text-xl font-extrabold"><span>Eingenommen</span><span>{fmtEuro(cash(s))}</span></p>}
      {s.waiting ? <p className="text-ink-soft">Diese Buchung wartet noch auf Empfang.</p> : <Button variant="soft" full busy={busy} onClick={undo}>Buchung zurücknehmen</Button>}
    </Modal>
  )
}
