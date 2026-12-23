import { useState } from 'react'
import { LuBellPlus, LuPencil, LuTrash2 } from 'react-icons/lu'
import { useMe } from '../lib/auth'
import { loadColonies, loadReminders } from '../lib/colonies'
import { q, useLoad } from '../lib/data'
import { fmtDate, isoDay } from '../lib/format'
import { QUEUED, saveOrQueue, useOnSynced, useSync } from '../lib/offline'
import { Link } from '../lib/router'
import { supabase } from '../lib/supabase'
import type { Colony, Reminder } from '../lib/types'
import { Badge, Button, Card, confirmAction, Empty, FormModal, Loaded, Select, TextField, toast, useAction, useForm } from '../components/ui'
import { Page } from '../components/Layout'

const inDays = (n: number, from = isoDay()) => { const [y, m, d] = from.split('-').map(Number); return isoDay(new Date(y, m - 1, d + n)) }
const DAYS: Record<string, string> = { 3: 'In 3 Tagen', 7: 'In 7 Tagen', 9: 'In 9 Tagen', 14: 'In 14 Tagen', 21: 'In 21 Tagen', 28: 'In 28 Tagen' }

/** Auswahl in Durchsicht und Schnelleingabe: gleich an die nächste Kontrolle erinnern lassen */
export function RemindField({ days, title, onDays, onTitle }: { days: string; title: string; onDays: (v: string) => void; onTitle: (v: string) => void }) {
  return (
    <div className="grid gap-3">
      <Select label="Erinnerung" options={DAYS} empty="Keine" value={days} onChange={onDays} />
      {days && <TextField label="Woran?" required maxLength={150} value={title} onChange={onTitle} />}
    </div>
  )
}
export const remindOp = (days: string, title: string, from: string, colonyId: string | null) => {
  const id = crypto.randomUUID()
  return { id, kind: 'insert' as const, table: 'reminders' as const, label: `Erinnerung: ${title}`, rows: [{ id, title: title.trim(), due_on: inDays(Number(days), from), colony_id: colonyId }] }
}

/** Offene Erinnerungen samt der Änderungen, die noch auf Empfang warten */
function useReminders() {
  const { me } = useMe()
  const { ops } = useSync()
  const state = useLoad(async () => {
    const [list, colonies] = await Promise.all([loadReminders(me.id), loadColonies(me.id)])
    return { list, colonies }
  }, [me.id])
  useOnSynced(state.reload)
  const done = new Set(ops.flatMap((o) => (o.kind === 'update' ? [o.key] : [])))
  const waiting = ops.flatMap((o) => (o.kind === 'insert' && o.table === 'reminders' ? (o.rows as Reminder[]) : []))
  const merge = (list: Reminder[]) => [...list, ...waiting.filter((w) => !list.some((r) => r.id === w.id))].filter((r) => !done.has(r.id)).sort((a, b) => a.due_on.localeCompare(b.due_on))
  return { state: { ...state, data: state.data && { ...state.data, list: merge(state.data.list) } }, waiting: new Set(waiting.map((w) => w.id)) }
}

function ReminderRows({ list, colonies, waiting, onEdit, onChanged }: {
  list: Reminder[]; colonies: Colony[]; waiting: Set<string>; onEdit?: (r: Reminder) => void; onChanged: () => void
}) {
  const { busy, run } = useAction()
  const today = isoDay()
  const finish = (r: Reminder) => run(async () => {
    const result = await saveOrQueue([{ id: crypto.randomUUID(), kind: 'update', table: 'reminders', key: r.id, values: { done_at: new Date().toISOString() }, label: `Erledigt: ${r.title}` }])
    toast(result === 'sent' ? 'Erledigt' : QUEUED)
    onChanged()
  })
  const remove = async (r: Reminder) => {
    if (!(await confirmAction('Erinnerung löschen?', `„${r.title}“ wird entfernt.`))) return
    if (await run(() => q(supabase.from('reminders').delete().eq('id', r.id)))) { toast('Erinnerung gelöscht'); onChanged() }
  }
  return (
    <Card className="py-1!">
      <ul>
        {list.map((r) => {
          const colony = colonies.find((c) => c.id === r.colony_id)
          return (
            <li key={r.id} className="flex items-center gap-1 border-b border-honey-200 last:border-0">
              <label className="flex min-h-16 shrink-0 cursor-pointer items-center pr-3">
                <input type="checkbox" checked={false} disabled={busy || waiting.has(r.id)} onChange={() => finish(r)} aria-label={`${r.title} erledigt`} className="size-7 accent-honey-500" />
              </label>
              <div className="min-w-0 flex-1 py-2 [overflow-wrap:anywhere]">
                <p className="text-lg font-extrabold leading-snug">{r.title}</p>
                <p className="flex flex-wrap items-center gap-x-2 text-ink-soft">
                  {r.due_on < today ? <Badge tone="red">Überfällig seit {fmtDate(r.due_on)}</Badge> : r.due_on === today ? <Badge>Heute</Badge> : fmtDate(r.due_on)}
                  {colony && <Link to={`/voelker/${colony.id}`} className="underline decoration-honey-500 underline-offset-4">{colony.name}</Link>}
                </p>
              </div>
              {onEdit && !waiting.has(r.id) && (
                <div className="flex">
                  <Button variant="ghost" className="px-0!" label={`${r.title} bearbeiten`} onClick={() => onEdit(r)}><LuPencil className="size-5" /></Button>
                  <Button variant="ghost" className="px-0!" label={`${r.title} löschen`} disabled={busy} onClick={() => remove(r)}><LuTrash2 className="size-5" /></Button>
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </Card>
  )
}

/** Startseite: nur, was in den nächsten 7 Tagen ansteht */
export function DueReminders() {
  const { state, waiting } = useReminders()
  if (!state.data) return null
  const soon = state.data.list.filter((r) => r.due_on <= inDays(7))
  return (
    <section className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <h2 className="text-2xl font-extrabold">Zu erledigen</h2>
        <Link to="/erinnerungen" className="inline-flex min-h-12 items-center font-bold underline decoration-honey-500 decoration-2 underline-offset-4">Alle Erinnerungen</Link>
      </div>
      {soon.length ? <ReminderRows list={soon.slice(0, 5)} colonies={state.data.colonies} waiting={waiting} onChanged={state.reload} />
        : <p className="text-ink-soft">In den nächsten 7 Tagen steht nichts an.</p>}
    </section>
  )
}

export function Reminders() {
  const { state, waiting } = useReminders()
  const [edit, setEdit] = useState<Reminder | 'new' | null>(null)
  return (
    <Page title="Erinnerungen" back={{ to: '/', label: 'Start' }} action={<Button onClick={() => setEdit('new')}><LuBellPlus className="size-5" /> Erinnerung</Button>}>
      <Loaded state={state} text="Erinnerungen werden geladen …">
        {({ list, colonies }) => (
          <>
            {list.length ? <ReminderRows list={list} colonies={colonies} waiting={waiting} onEdit={setEdit} onChanged={state.reload} />
              : <Empty title="Keine offenen Erinnerungen" text="Lass dich zum Beispiel an die nächste Schwarmkontrolle oder das Ende einer Behandlung erinnern." />}
            {edit && <ReminderForm item={edit === 'new' ? null : edit} colonies={colonies} onClose={() => setEdit(null)} onSaved={state.reload} />}
          </>
        )}
      </Loaded>
    </Page>
  )
}

export function ReminderForm({ item, colonies, colonyId, onClose, onSaved }: { item: Reminder | null; colonies: Colony[]; colonyId?: string; onClose: () => void; onSaved: () => void }) {
  const { f, set } = useForm({ title: item?.title ?? '', due: item?.due_on ?? inDays(7), colony: item?.colony_id ?? colonyId ?? '' })
  const save = async () => {
    const row = { title: f.title.trim(), due_on: f.due, colony_id: f.colony || null }
    if (item) {
      await q(supabase.from('reminders').update(row).eq('id', item.id).select().single())
      toast('Erinnerung gespeichert')
    } else {
      const id = crypto.randomUUID()
      const result = await saveOrQueue([{ id, kind: 'insert', table: 'reminders', rows: [{ id, ...row }], label: `Erinnerung: ${row.title}` }])
      toast(result === 'sent' ? 'Erinnerung angelegt' : QUEUED)
    }
    onSaved()
  }
  const active = colonies.filter((c) => c.status === 'active' || c.id === f.colony)
  return (
    <FormModal title={item ? 'Erinnerung bearbeiten' : 'Erinnerung anlegen'} onSave={save} onClose={onClose}>
      <TextField label="Woran?" required maxLength={200} placeholder="z. B. Schwarmkontrolle" value={f.title} onChange={set('title')} />
      <TextField label="Datum" type="date" required value={f.due} onChange={set('due')} />
      <Select label="Volk" options={Object.fromEntries(active.map((c) => [c.id, c.name]))} empty="Kein bestimmtes Volk" value={f.colony} onChange={set('colony')} />
    </FormModal>
  )
}
