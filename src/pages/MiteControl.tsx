import { useContext, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { LuCalendarClock, LuCloudUpload, LuDroplet, LuDroplets, LuTrash2 } from 'react-icons/lu'
import { q, useLoad } from '../lib/data'
import { fmtDate, isoDay } from '../lib/format'
import { QUEUED, saveOrQueue, useOnSynced, useSync } from '../lib/offline'
import { supabase } from '../lib/supabase'
import { trapFinished, trapSteps } from '../lib/trap'
import type { BroodTrap } from '../lib/trap'
import type { Acid, Colony, MiteTreatment } from '../lib/types'
import { loadTraps, loadTreatments } from '../lib/varroa'
import { Badge, Button, Card, confirmAction, cx, FormModal, Select, TextField, toast, useAction, useForm } from '../components/ui'
import { Access, Author } from './HiveAccess'
import { TreatmentForm, TreatmentList } from './Treatments'

/** Varroa bekämpfen: Bannwabenverfahren planen oder eine Säurebehandlung festhalten */
export function MiteControl({ colony, onChanged }: { colony: Colony; onChanged: () => void }) {
  const { add } = useContext(Access)
  const state = useLoad(() => loadTraps(colony.id), [colony.id])
  const acids = useLoad(() => loadTreatments(colony.id), [colony.id])
  useOnSynced(state.reload)
  useOnSynced(acids.reload)
  const { ops } = useSync()
  const [form, setForm] = useState(false)
  const [acid, setAcid] = useState<{ kind: Acid; item: MiteTreatment | null } | null>(null)
  const queued = ops.flatMap((o) => (o.kind === 'insert' && o.table === 'mite_treatments' ? (o.rows as MiteTreatment[]) : [])).filter((t) => t.colony_id === colony.id)
  const waiting = ops.flatMap((o) => (o.kind === 'insert' && o.table === 'brood_traps' ? (o.rows as BroodTrap[]) : [])).filter((t) => t.colony_id === colony.id)
  if (!state.data || !acids.data) return null
  const treatments = [...queued.filter((w) => !acids.data!.some((t) => t.id === w.id)), ...acids.data]
  const saved = state.data
  const list = [...waiting.filter((w) => !saved.some((t) => t.id === w.id)).map((w) => ({ ...w, done_steps: [] })), ...saved]
  const open = list.filter((t) => !trapFinished(t)), finished = list.filter(trapFinished)
  const reload = () => { state.reload(); acids.reload(); onChanged() }
  return (
    <section className="grid gap-3">
      <h3 className="text-xl font-extrabold">Varroa bekämpfen</h3>
      {add && colony.status === 'active' && (
        <Card>
          <p className="font-bold">Womit möchtest du bekämpfen?</p>
          <div className="mt-3 grid gap-2 sm:grid-cols-3">
            <Choice icon={<LuCalendarClock className="size-6" />} title="Bannwabe" text={open.length ? 'Terminplan läuft' : 'Ohne Medikamente, mit Terminplan'} disabled={open.length > 0} onClick={() => setForm(true)} />
            <Choice icon={<LuDroplet className="size-6" />} title="Ameisensäure" text="Behandlung eintragen" onClick={() => setAcid({ kind: 'ameisensaeure', item: null })} />
            <Choice icon={<LuDroplets className="size-6" />} title="Oxalsäure" text="Behandlung eintragen" onClick={() => setAcid({ kind: 'oxalsaeure', item: null })} />
          </div>
        </Card>
      )}
      {open.map((t) => <Plan key={t.id} trap={t} waiting={waiting.some((w) => w.id === t.id)} onChanged={reload} />)}
      <TreatmentList list={treatments} waiting={new Set(queued.map((t) => t.id))} onEdit={(item) => setAcid({ kind: item.kind, item })} onChanged={reload} />
      {finished.length > 0 && (
        <Card className="py-1!">
          <ul>{finished.map((t) => <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-honey-200 py-3 last:border-0"><span><b>{fmtDate(t.started_on)} bis {fmtDate(trapSteps(t.started_on, t.combs)[t.combs + 1].date)}</b>, Bannwabenverfahren mit {t.combs} Waben</span><Badge tone="green">Abgeschlossen</Badge></li>)}</ul>
        </Card>
      )}
      {acid && <TreatmentForm colony={colony} kind={acid.kind} item={acid.item} onClose={() => setAcid(null)} onSaved={reload} />}
      {form && <TrapForm colony={colony} onClose={() => setForm(false)} onSaved={reload} />}
    </section>
  )
}

const Choice = ({ icon, title, text, disabled, onClick }: { icon: ReactNode; title: string; text: string; disabled?: boolean; onClick: () => void }) => (
  <button type="button" disabled={disabled} onClick={onClick} className="flex min-h-16 items-center gap-3 rounded-xl bg-honey-100 px-3 py-2 text-left hover:bg-honey-200 disabled:opacity-60">
    <span className="text-honey-700" aria-hidden>{icon}</span><span><b className="block">{title}</b><span className="text-sm text-ink-soft">{text}</span></span>
  </button>
)

function Plan({ trap, waiting, onChanged }: { trap: BroodTrap; waiting: boolean; onChanged: () => void }) {
  const { mayEdit } = useContext(Access)
  const { busy, run } = useAction()
  const [move, setMove] = useState(false)
  const editable = !waiting && mayEdit(trap.created_by)
  const steps = trapSteps(trap.started_on, trap.combs)
  const today = isoDay()
  const next = steps.find((s) => !trap.done_steps.includes(s.step))
  const toggle = (step: number) => run(async () => {
    const done_steps = trap.done_steps.includes(step) ? trap.done_steps.filter((s) => s !== step) : [...trap.done_steps, step].sort()
    await q(supabase.from('brood_traps').update({ done_steps }).eq('id', trap.id).select().single())
    if (step === trap.combs + 1) toast('Bannwabenverfahren abgeschlossen')
    onChanged()
  })
  const remove = async () => {
    if (!(await confirmAction('Terminplan löschen?', 'Auch die Erinnerungen dazu verschwinden. Denk daran, die Königin freizulassen und verdeckelte Bannwaben zu entnehmen.', 'Löschen'))) return
    if (await run(() => q(supabase.from('brood_traps').delete().eq('id', trap.id)))) { toast('Terminplan gelöscht'); onChanged() }
  }
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-extrabold">Bannwabenverfahren mit {trap.combs} Waben, Start am {fmtDate(trap.started_on)}</p>
        {waiting && <Badge><LuCloudUpload className="size-4" /> Wartet auf Empfang</Badge>}
      </div>
      <Author by={trap.created_by} />
      <ol className="mt-2">
        {steps.map((s) => {
          const done = trap.done_steps.includes(s.step), current = s.step === next?.step
          return (
            <li key={s.step} className="flex gap-3 border-t border-honey-200 py-3">
              <label className="flex size-11 shrink-0 items-start justify-center pt-0.5">
                <input type="checkbox" checked={done} disabled={busy || !editable} onChange={() => toggle(s.step)} aria-label={`Tag ${s.day}, ${s.title}: erledigt`} className="size-7 accent-honey-500" />
              </label>
              <div className="min-w-0 flex-1">
                <p className={cx('font-extrabold', done && 'text-ink-soft line-through')}>{s.title}</p>
                <p className="flex flex-wrap items-center gap-x-2 text-ink-soft">Tag {s.day}, {fmtDate(s.date)} {!done && (s.date < today ? <Badge tone="red">Überfällig</Badge> : s.date === today ? <Badge>Heute</Badge> : null)}</p>
                {current && <ul className="mt-1.5 list-disc pl-5">{s.todo.map((x) => <li key={x}>{x}</li>)}</ul>}
              </div>
            </li>
          )
        })}
      </ol>
      <p className="rounded-xl bg-honey-100 p-3 text-sm">Halte die Tage genau ein. Entnimm verdeckelte Bannwaben höchstens 2 Tage später: Ab dem 21. Tag schlüpft die Brut, und die Milben sind wieder im Volk.</p>
      {editable && (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="soft" disabled={busy} onClick={() => setMove(true)}><LuCalendarClock className="size-5" /> Start ändern</Button>
          <Button variant="ghost" disabled={busy} onClick={remove}><LuTrash2 className="size-5" /> Löschen</Button>
        </div>
      )}
      {move && <MoveForm trap={trap} onClose={() => setMove(false)} onSaved={onChanged} />}
    </Card>
  )
}

const Preview = ({ start, combs }: { start: string; combs: number }) => (
  <ol className="rounded-xl bg-honey-100 p-3" aria-label="Terminplan">
    {trapSteps(start, combs).map((s) => <li key={s.step} className="flex justify-between gap-3 py-0.5"><span>{s.title}</span><b className="shrink-0">{fmtDate(s.date)}</b></li>)}
  </ol>
)

function TrapForm({ colony, onClose, onSaved }: { colony: Colony; onClose: () => void; onSaved: () => void }) {
  const { f, set } = useForm({ start: isoDay(), combs: '3' })
  const draft = useRef(crypto.randomUUID())
  const end = f.start ? trapSteps(f.start, Number(f.combs))[Number(f.combs) + 1].date : ''
  const save = async () => {
    const result = await saveOrQueue([{ id: draft.current, kind: 'insert', table: 'brood_traps', rows: [{ id: draft.current, colony_id: colony.id, started_on: f.start, combs: Number(f.combs) }], label: `Bannwabenverfahren ${colony.name}` }])
    toast(result === 'sent' ? 'Terminplan und Erinnerungen angelegt' : QUEUED)
    onSaved()
  }
  return (
    <FormModal title="Bannwabenverfahren planen" submit="Plan anlegen" onSave={save} onClose={onClose}>
      <TextField label="Starttag" type="date" required value={f.start} onChange={set('start')} />
      <Select label="Anzahl Rähmchen (Bannwaben)" required options={{ 2: '2 Rähmchen', 3: '3 Rähmchen (üblich)', 4: '4 Rähmchen' }} value={f.combs} onChange={set('combs')} />
      {f.start && <Preview start={f.start} combs={Number(f.combs)} />}
      {f.combs === '2' && <p className="font-bold">Mit nur 2 Rähmchen ist die alte Brut außerhalb beim Freilassen noch nicht ganz geschlüpft. Dort bleiben Milben zurück, üblich sind deshalb 3.</p>}
      {Number(end.slice(5, 7)) >= 9 && <p className="font-bold">Der Plan endet erst am {fmtDate(end)}. Dann fehlt dem Volk womöglich Brut für die Winterbienen. Sprich einen so späten Start mit deinem Bienensachverständigen ab.</p>}
      <div>
        <p className="font-bold">Leg dir bereit</p>
        <ul className="list-disc pl-5"><li>eine Wabentasche aus Absperrgitter</li><li>{f.combs} leere, ausgebaute Brutwaben, nummeriert und mit einem kleinen Loch in der Mitte, damit die Königin die Seite wechseln kann</li></ul>
      </div>
      <p className="text-ink-soft">Zu jedem Termin ab heute bekommst du eine Erinnerung.</p>
    </FormModal>
  )
}

function MoveForm({ trap, onClose, onSaved }: { trap: BroodTrap; onClose: () => void; onSaved: () => void }) {
  const { f, set } = useForm({ start: trap.started_on })
  return (
    <FormModal title="Start ändern" onClose={onClose} onSave={async () => {
      await q(supabase.from('brood_traps').update({ started_on: f.start }).eq('id', trap.id).select().single())
      toast('Termine und Erinnerungen verschoben')
      onSaved()
    }}>
      <TextField label="Starttag" type="date" required value={f.start} onChange={set('start')} />
      {f.start && <Preview start={f.start} combs={trap.combs} />}
      <p className="text-ink-soft">Alle offenen Erinnerungen wandern mit.</p>
    </FormModal>
  )
}
