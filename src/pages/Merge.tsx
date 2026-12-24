import { useState } from 'react'
import { LuCombine } from 'react-icons/lu'
import { useMe } from '../lib/auth'
import { q } from '../lib/data'
import { sortColonies } from '../lib/colonies'
import { isoDay, numText, orNull, requireNum, UserError } from '../lib/format'
import { supabase } from '../lib/supabase'
import type { Colony } from '../lib/types'
import { Check, cx, FormModal, TextArea, TextField, toast, useForm } from '../components/ui'
import { colonyKind, QueenYear } from '../components/Hive'
import { PickMany, Toggle } from '../components/Toggle'

const OPEN = 'offen'

/** Eine Antwort aus mehreren, mit großen Flächen zum Antippen */
function Choice({ name, checked, onChange, children }: { name: string; checked: boolean; onChange: () => void; children: any }) {
  return (
    <label className={cx('flex min-h-14 cursor-pointer items-center gap-3 rounded-xl bg-white px-3 py-2 ring-1', checked ? 'ring-2 ring-honey-500' : 'ring-honey-200')}>
      <input type="radio" name={name} checked={checked} onChange={onChange} className="size-6 shrink-0 accent-honey-500" />
      <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
    </label>
  )
}

/** Völker vereinigen: Ableger zusammenlegen oder einem Wirtschaftsvolk zusetzen. from ist das Volk, von dem aus es geöffnet wurde. */
export function MergeDialog({ colonies, from, onClose, onMerged }: { colonies: Colony[]; from?: string; onClose: () => void; onMerged: (id: string) => void }) {
  const { me } = useMe()
  const active = sortColonies(colonies.filter((c) => c.status === 'active'))
  const [picked, setPicked] = useState<string[]>(from ? [from] : [])
  const [stays, setStays] = useState<string | null>(null)
  const [queen, setQueen] = useState<string | null>(null)
  const { f, set } = useForm({ date: isoDay(), note: '', remind: true })
  // Name, Art und Zargen richten sich nach dem bleibenden Volk, bis jemand sie selbst ändert
  const [own, setOwn] = useState<{ name?: string; split?: boolean; boxes?: string; supers?: string }>({})

  const chosen = active.filter((c) => picked.includes(c.id))
  // Vorschlag: Es geht im Wirtschaftsvolk weiter
  const target = chosen.find((c) => c.id === stays) ?? chosen.find((c) => !c.is_split) ?? chosen.find((c) => c.id === from) ?? chosen[0]
  const ready = chosen.length >= 2 && target !== undefined
  const queenFrom = chosen.find((c) => c.id === queen)
  const name = own.name ?? target?.name ?? '', boxes = own.boxes ?? numText(target?.boxes ?? 1), supers = own.supers ?? numText(target?.honey_supers ?? 0)
  const split = Boolean(target?.is_split) && (own.split ?? false)
  const gone = chosen.filter((c) => c.id !== target?.id)

  const pick = (ids: string[]) => {
    if (ids.length > 10) { toast('Höchstens zehn Völker auf einmal', 'error'); return }
    setPicked(ids)
    if (stays && !ids.includes(stays)) { setStays(null); setOwn({}) }
    if (queen && queen !== OPEN && !ids.includes(queen)) setQueen(null)
  }
  const save = async () => {
    if (!ready) throw new UserError('Wähle mindestens zwei Völker aus.')
    if (!queen) throw new UserError('Wähle aus, welche Königin bleibt.')
    if (!name.trim()) throw new UserError('Bitte gib dem Volk einen Namen.')
    if (f.date > isoDay()) throw new UserError('Das Datum liegt in der Zukunft.')
    const later = new Date(); later.setDate(later.getDate() + 7)
    await q(supabase.rpc('unite_colonies', {
      _ids: chosen.map((c) => c.id), _target: target.id, _queen: queen === OPEN ? null : queen, _on: f.date,
      _boxes: requireNum(boxes, 'Zargen', { max: 20, int: true }), _supers: requireNum(supers || '0', 'Honigräume', { max: 20, int: true }),
      _name: name.trim(), _split: split, _note: orNull(f.note), _remind_on: queen === OPEN && f.remind && target.owner_id === me.id ? isoDay(later) : null,
    }))
    toast(`Vereinigt: ${name.trim()}`)
    onMerged(target.id)
  }
  return (
    <FormModal title="Völker vereinigen" submit="Vereinigen" onSave={save} onClose={onClose}>
      <PickMany title="Welche Völker kommen zusammen?" all={false} items={active} picked={picked} onChange={pick} />
      {!ready ? <p className="text-ink-soft">Wähle mindestens zwei Völker: zum Beispiel zwei Ableger, oder einen Ableger und das Wirtschaftsvolk, zu dem er kommt.</p> : (
        <>
          <fieldset className="grid gap-2">
            <legend className="mb-2 font-bold">In welchem Volk geht es weiter?</legend>
            {chosen.map((c) => (
              <Choice key={c.id} name="stays" checked={c.id === target.id} onChange={() => { setStays(c.id); setOwn({}) }}>
                <b>{c.name}</b> <span className="text-ink-soft">({colonyKind(c).label})</span>
              </Choice>
            ))}
            <p className="text-sm text-ink-soft">Dort läuft die Stockkarte weiter. {gone.length === 1 ? 'Das andere Volk kommt' : 'Die anderen Völker kommen'} ins Archiv, alle Aufzeichnungen bleiben erhalten.</p>
          </fieldset>
          <fieldset className="grid gap-2">
            <legend className="mb-2 font-bold">Welche Königin bleibt?</legend>
            {chosen.map((c) => (
              <Choice key={c.id} name="queen" checked={queen === c.id} onChange={() => setQueen(c.id)}>
                <b>Königin aus {c.name}</b><span className="block text-ink-soft">{c.queen_year ? <>Jahr <QueenYear year={c.queen_year} /></> : 'Jahr unbekannt'}</span>
              </Choice>
            ))}
            <Choice name="queen" checked={queen === OPEN} onChange={() => setQueen(OPEN)}><b>Weiß ich noch nicht</b><span className="block text-ink-soft">Du kannst sie später beim Volk unter „Königin“ nachtragen.</span></Choice>
            {queen === OPEN && target.owner_id === me.id && <Check label="In 7 Tagen erinnern nachzusehen" checked={f.remind} onChange={set('remind')} />}
          </fieldset>
          <TextField label="Name nach dem Vereinigen" required maxLength={100} value={name} onChange={(v) => setOwn({ ...own, name: v })} />
          {target.is_split && (
            <div>
              <p className="mb-1 font-bold">Das Volk ist danach ein</p>
              <div className="flex gap-2 [&>button:last-child]:flex-[1.6]" role="group" aria-label="Art">
                <Toggle color="bg-leaf text-white" on={split} onClick={() => setOwn({ ...own, split: true })}>Ableger</Toggle>
                <Toggle color="bg-honey-400 text-ink" on={!split} onClick={() => setOwn({ ...own, split: false })}>Wirtschaftsvolk</Toggle>
              </div>
            </div>
          )}
          <div className="grid grid-cols-2 gap-4">
            <TextField label="Zargen danach" decimal required value={boxes} onChange={(v) => setOwn({ ...own, boxes: v })} />
            <TextField label="Honigräume danach" decimal value={supers} onChange={(v) => setOwn({ ...own, supers: v })} />
          </div>
          <TextField label="Vereinigt am" type="date" required value={f.date} onChange={set('date')} />
          <TextArea label="Notiz" rows={2} maxLength={1000} hint="z. B. mit Zeitungspapier, andere Königin entnommen" value={f.note} onChange={set('note')} />
          <p className="flex gap-3 rounded-xl bg-honey-100 p-3"><LuCombine className="mt-0.5 size-6 shrink-0" aria-hidden /><span className="min-w-0 [overflow-wrap:anywhere]">
            <b>{gone.map((c) => c.name).join(' und ')}</b> {gone.length === 1 ? 'geht' : 'gehen'} in <b>{name || target.name}</b> auf.{' '}
            {queenFrom ? <>Es bleibt die Königin aus <b>{queenFrom.name}</b>.</> : queen === OPEN ? 'Welche Königin bleibt, ist noch offen.' : 'Wähle noch aus, welche Königin bleibt.'}
          </span></p>
        </>
      )}
    </FormModal>
  )
}
