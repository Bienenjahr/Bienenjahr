import { useContext, useRef, useState } from 'react'
import { LuCloudUpload, LuPencil, LuTrash2 } from 'react-icons/lu'
import { useMe } from '../lib/auth'
import { loadColonies, loadColoniesOf, sortColonies } from '../lib/colonies'
import { q, useLoad } from '../lib/data'
import { fmtDate, fmtNum, isoDay, numText, orNull, parseNum, requireNum, UserError } from '../lib/format'
import { QUEUED, saveOrQueue } from '../lib/offline'
import { supabase } from '../lib/supabase'
import { ACIDS } from '../lib/types'
import type { Acid, Colony, MiteTreatment } from '../lib/types'
import { Badge, Button, Card, confirmAction, FormModal, Select, TextArea, TextField, toast, useAction, useForm } from '../components/ui'
import { PickMany } from '../components/Toggle'
import { Access, Author } from './HiveAccess'

export const treatmentText = (t: MiteTreatment) => `${t.product}, ${fmtNum(t.amount, 2)} ${t.unit}${t.method ? `, ${t.method}` : ''}`

export function TreatmentList({ list, waiting, onEdit, onChanged }: { list: MiteTreatment[]; waiting: Set<string>; onEdit: (t: MiteTreatment) => void; onChanged: () => void }) {
  const { mayEdit } = useContext(Access)
  const { run } = useAction()
  const remove = async (t: MiteTreatment) => {
    if (!(await confirmAction('Behandlung löschen?', 'Behandlungen musst du mindestens 5 Jahre nachweisen können. Lösche nur falsche Einträge.'))) return
    if (await run(() => q(supabase.from('mite_treatments').delete().eq('id', t.id)))) { toast('Behandlung gelöscht'); onChanged() }
  }
  if (!list.length) return null
  return (
    <Card className="py-1!">
      <ul>
        {list.map((t) => (
          <li key={t.id} className="flex items-center gap-3 border-b border-honey-200 py-3 last:border-0">
            <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              <p className="font-extrabold">{ACIDS[t.kind].name} am {fmtDate(t.treated_on)}{t.ended_on && t.ended_on !== t.treated_on && ` bis ${fmtDate(t.ended_on)}`}</p>
              <p>{treatmentText(t)}</p>
              {(t.batch || t.waiting_days !== null || t.supplier) && <p className="text-sm text-ink-soft">{[t.batch && `Charge ${t.batch}`, t.waiting_days !== null && `Wartezeit ${t.waiting_days} Tage`, t.supplier && `bezogen von ${t.supplier}`].filter(Boolean).join(', ')}</p>}
              {t.note && <p className="whitespace-pre-line text-ink-soft">{t.note}</p>}
              <Author by={t.created_by} />
            </div>
            {waiting.has(t.id) ? <Badge><LuCloudUpload className="size-4" /> Wartet auf Empfang</Badge> : mayEdit(t.created_by) && (
              <div className="-mr-2 flex shrink-0">
                <Button variant="ghost" className="px-0!" label={`Behandlung vom ${fmtDate(t.treated_on)} bearbeiten`} onClick={() => onEdit(t)}><LuPencil className="size-5" /></Button>
                <Button variant="ghost" className="px-0!" label={`Behandlung vom ${fmtDate(t.treated_on)} löschen`} onClick={() => remove(t)}><LuTrash2 className="size-5" /></Button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </Card>
  )
}

const OTHER = 'anderes'

export interface TreatmentValues { product: string; other: string; from: string; to: string; amount: string; unit: string; method: string; waiting: string; batch: string; supplier: string; note: string }
export const treatmentValues = (kind: Acid, item: MiteTreatment | null): TreatmentValues => {
  const known = !item || ACIDS[kind].products.includes(item.product)
  return {
    product: item ? (known ? item.product : OTHER) : '', other: known ? '' : item!.product, from: item?.treated_on ?? isoDay(), to: item?.ended_on ?? '', amount: numText(item?.amount), unit: item?.unit ?? 'ml',
    method: item?.method ?? '', waiting: numText(item?.waiting_days), batch: item?.batch ?? '', supplier: item?.supplier ?? '', note: item?.note ?? '',
  }
}
/** Prüft die Angaben und wandelt sie in das gespeicherte Format um */
export function readTreatment(f: TreatmentValues) {
  const product = f.product === OTHER ? f.other.trim() : f.product
  if (!product) throw new UserError('Bitte wähle aus, welches Mittel du verwendet hast.')
  if (f.to && f.to < f.from) throw new UserError('Das Ende liegt vor dem Beginn der Behandlung.')
  return {
    product, treated_on: f.from, ended_on: f.to || null, amount: requireNum(f.amount, 'Menge', { min: 0.01, max: 10000 }), unit: f.unit,
    method: orNull(f.method), waiting_days: parseNum(f.waiting, 'Wartezeit', { max: 365, int: true }), batch: orNull(f.batch), supplier: orNull(f.supplier), note: orNull(f.note),
  }
}

export function TreatmentFields({ kind, f, set, start = true }: { kind: Acid; f: TreatmentValues; set: (key: keyof TreatmentValues) => (value: string) => void; start?: boolean }) {
  const acid = ACIDS[kind]
  return (
    <>
      <Select label={`Welche ${acid.name}?`} required options={{ ...Object.fromEntries(acid.products.map((p) => [p, p])), [OTHER]: 'Anderes Mittel …' }} empty="Bitte wählen" value={f.product} onChange={set('product')} />
      {f.product === OTHER && <TextField label="Name des Mittels" required maxLength={200} value={f.other} onChange={set('other')} />}
      <div className="grid gap-4 sm:grid-cols-2">
        {start && <TextField label="Behandelt am" type="date" required value={f.from} onChange={set('from')} />}
        <TextField label={start ? 'Bis (falls länger)' : 'Behandlung bis (falls länger)'} type="date" value={f.to} onChange={set('to')} />
      </div>
      <div className="grid grid-cols-2 gap-4">
        <TextField label="Menge je Volk" decimal required value={f.amount} onChange={set('amount')} />
        <Select label="Einheit" required options={['ml', 'g', 'Streifen']} value={f.unit} onChange={set('unit')} />
      </div>
      <Select label="Anwendung" options={acid.methods} empty="Keine Angabe" value={f.method} onChange={set('method')} />
      <fieldset className="grid gap-4 rounded-xl bg-honey-100 p-3">
        <legend className="float-left font-bold">Fürs Bestandsbuch</legend>
        <p className="clear-both text-sm text-ink-soft">Steht auf Packung und Rechnung.</p>
        <div className="grid grid-cols-2 gap-4">
          <TextField label="Charge" maxLength={100} value={f.batch} onChange={set('batch')} />
          <TextField label="Wartezeit" decimal suffix="Tage" value={f.waiting} onChange={set('waiting')} />
        </div>
        <TextField label="Bezogen von" maxLength={200} value={f.supplier} onChange={set('supplier')} />
      </fieldset>
      <TextArea label={start ? 'Notiz' : 'Notiz zur Behandlung'} rows={2} maxLength={1000} hint="Zum Beispiel Temperatur" value={f.note} onChange={set('note')} />
      <p className="text-ink-soft">Halte dich bei Menge, Temperatur und Schutzkleidung an die Packungsbeilage.</p>
    </>
  )
}

export function TreatmentForm({ colony, kind, item, onClose, onSaved }: { colony: Colony; kind: Acid; item: MiteTreatment | null; onClose: () => void; onSaved: () => void }) {
  const { me } = useMe()
  const acid = ACIDS[kind]
  const { f, set } = useForm(treatmentValues(kind, item))
  const [more, setMore] = useState<string[]>([])
  const others = useLoad(async () => (item ? [] : (await (colony.owner_id === me.id ? loadColonies(me.id) : loadColoniesOf(colony.owner_id))).filter((c) => c.status === 'active' && c.id !== colony.id)), [colony.id])
  const ids = useRef<Record<string, string>>({}) // gleiche id bei einem zweiten Versuch: kein doppelter Eintrag
  const save = async () => {
    const row = readTreatment(f)
    const all = [colony.id, ...more]
    let done: 'sent' | 'queued' = 'sent'
    if (item) await q(supabase.from('mite_treatments').update(row).eq('id', item.id))
    else {
      const rows = all.map((colony_id) => ({ id: (ids.current[colony_id] ??= crypto.randomUUID()), colony_id, kind, ...row }))
      done = await saveOrQueue([{ id: rows[0].id, kind: 'insert', table: 'mite_treatments', rows, label: `${acid.name}, ${all.length === 1 ? colony.name : `${all.length} Völker`}, ${fmtDate(f.from)}` }])
    }
    toast(done === 'queued' ? QUEUED : all.length === 1 ? 'Behandlung gespeichert' : `Behandlung für ${all.length} Völker gespeichert`)
    onSaved()
  }
  return (
    <FormModal title={`${acid.name} ${item ? 'bearbeiten' : 'eintragen'}`} onSave={save} onClose={onClose}>
      <TreatmentFields kind={kind} f={f} set={set} />
      {Boolean(others.data?.length) && <PickMany title={`Gleich auch eintragen für (außer ${colony.name})`} items={sortColonies(others.data!)} picked={more} onChange={setMore} />}
    </FormModal>
  )
}
