import { useContext, useMemo, useRef, useState } from 'react'
import { LuCloudUpload, LuPencil, LuPlus, LuTrash2 } from 'react-icons/lu'
import { q, useLoad } from '../lib/data'
import { fmtDate, fmtNum, isoDay, numText, orNull, requireNum } from '../lib/format'
import { cached, QUEUED, readCache, saveOrQueue, useOnSynced, useSync } from '../lib/offline'
import { supabase } from '../lib/supabase'
import type { Colony, MiteCount, QueenChange } from '../lib/types'
import { isYoung, judge, loadVarroa, perDay, toPoints, yearAgo } from '../lib/varroa'
import { Badge, Button, Card, confirmAction, Empty, FormModal, Loaded, Tabs, TextArea, TextField, toast, useAction, useForm } from '../components/ui'
import { QueenYear } from '../components/Hive'
import { MiteControl } from './MiteControl'
import { Access, Author } from './HiveAccess'
import { MiteChart } from '../components/MiteChart'

const Actions = ({ what, onEdit, onDelete }: { what: string; onEdit: () => void; onDelete: () => void }) => (
  <div className="-mr-2 flex shrink-0">
    <Button variant="ghost" className="px-0!" label={`${what} bearbeiten`} onClick={onEdit}><LuPencil className="size-5" /></Button>
    <Button variant="ghost" className="px-0!" label={`${what} löschen`} onClick={onDelete}><LuTrash2 className="size-5" /></Button>
  </div>
)
const Waiting = () => <Badge><LuCloudUpload className="size-4" /> Wartet auf Empfang</Badge>

// ------------------------------------------------------------ Varroa-Verlauf
export function Varroa({ colony }: { colony: Colony }) {
  const { add: own, mayEdit } = useContext(Access)
  const state = useLoad(() => loadVarroa(colony.id), [colony.id])
  useOnSynced(state.reload)
  const { ops } = useSync()
  const [edit, setEdit] = useState<MiteCount | 'new' | null>(null)
  const [range, setRange] = useState<'jahr' | 'alles'>('jahr')
  const [all, setAll] = useState(false)
  const { run } = useAction()
  const waiting = ops.flatMap((o) => (o.kind === 'insert' && o.table === 'mite_counts' ? (o.rows as MiteCount[]) : [])).filter((m) => m.colony_id === colony.id)
  const queue = waiting.map((w) => w.id).join()
  const data = useMemo(() => {
    if (!state.data) return null
    const { counts, inspections, traps, acids } = state.data
    const late = ops.flatMap((o) => (o.kind === 'inspections' ? (o.rows as typeof inspections) : [])).filter((i) => i.colony_id === colony.id && !inspections.some((x) => x.id === i.id))
    return toPoints([...waiting.filter((w) => !counts.some((c) => c.id === w.id)), ...counts], [...late, ...inspections], traps, acids)
  }, [state.data, queue, ops.length]) // eslint-disable-line react-hooks/exhaustive-deps
  const remove = async (m: MiteCount) => {
    if (!(await confirmAction('Zählung löschen?', `Der Wert vom ${fmtDate(m.counted_on)} verschwindet aus dem Verlauf.`))) return
    if (await run(() => q(supabase.from('mite_counts').delete().eq('id', m.id)))) { toast('Zählung gelöscht'); state.reload() }
  }
  const since = yearAgo()
  const list = [...(data?.points ?? [])].reverse()
  return (
    <>
      {own && <Button full onClick={() => setEdit('new')}><LuPlus className="size-5" /> Milben zählen</Button>}
      <Loaded state={{ ...state, data }} text="Varroa-Verlauf wird geladen …">
        {({ points, treatments }) => {
          if (!points.length) return <Empty title="Noch kein Verlauf" text={own ? 'Leg die Windel ein, zähl nach ein paar Tagen die Milben und trag das Ergebnis ein. Ab der zweiten Zählung siehst du die Kurve.' : 'Für dieses Volk wurden noch keine Milben gezählt.'} />
          const last = points[points.length - 1], before = points[points.length - 2]
          const young = isYoung(colony, Number(last.date.slice(0, 4)))
          const verdict = judge(last, colony)
          const old = points.some((p) => p.date < since) || treatments.some((t) => t.date < since)
          const from = range === 'jahr' ? since : '2000-01-01'
          const visible = points.filter((p) => p.date >= from)
          return (
            <>
              <Card>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-ink-soft">Zuletzt am {fmtDate(last.date)}</p>
                    <p className="text-3xl font-black leading-tight">{fmtNum(last.value, 1)} <span className="text-lg font-extrabold">{last.value === 1 ? 'Milbe' : 'Milben'} pro Tag</span></p>
                    {before && <p className="text-ink-soft">{last.value === before.value ? 'Gleich wie' : last.value > before.value ? 'Mehr als' : 'Weniger als'} am {fmtDate(before.date)} ({fmtNum(before.value, 1)})</p>}
                  </div>
                  {verdict && <Badge tone={verdict.tone}>{verdict.label}</Badge>}
                </div>
                {verdict && verdict.tone !== 'green' && <p className="mt-2 font-bold">{verdict.text}</p>}
              </Card>
              <Card>
                {old && <div className="mb-4"><Tabs label="Zeitraum" tabs={{ jahr: '12 Monate', alles: 'Alles' }} value={range} onChange={setRange} /></div>}
                {visible.length ? <MiteChart colony={colony} points={visible} treatments={treatments.filter((t) => t.date >= from)} from={from} /> : <p className="text-ink-soft">In den letzten 12 Monaten wurde nicht gezählt.</p>}
                <p className="mt-3 text-sm text-ink-soft">Bewertet wird nur von Juli bis November: kritisch über {young ? 5 : 10} Milben pro Tag bis September, danach über 0,5. {young ? 'Für deinen Ableger gelten in diesem Jahr die strengeren Werte für Jungvölker.' : 'Für junge Ableger gelten strengere Werte.'} Das sind Richtwerte, keine Diagnose. Während einer Behandlung fallen mehr Milben als sonst.</p>
              </Card>
            </>
          )
        }}
      </Loaded>
      <MiteControl colony={colony} onChanged={state.reload} />
      {list.length > 0 && (
        <>
          <h3 className="text-xl font-extrabold">Alle Werte</h3>
          <Card className="py-1!">
            <ul>
              {list.slice(0, all ? undefined : 8).map((p) => (
                <li key={p.id} className="flex min-h-14 items-center gap-3 border-b border-honey-200 py-2 last:border-0">
                  <div className="min-w-0 flex-1">
                    <p><b>{fmtNum(p.value, 1)} pro Tag</b>, {fmtDate(p.date)}</p>
                    <p className="text-sm text-ink-soft [overflow-wrap:anywhere]">{p.count ? `${p.count.mites} Milben in ${p.count.days === 1 ? 'einem Tag' : `${p.count.days} Tagen`}${p.count.note ? `. ${p.count.note}` : ''}` : 'Aus der Durchsicht'}</p>
                    <Author by={p.count?.created_by} />
                  </div>
                  {waiting.some((w) => w.id === p.id) ? <Waiting /> : p.count && mayEdit(p.count.created_by) && <Actions what={`Zählung vom ${fmtDate(p.date)}`} onEdit={() => setEdit(p.count!)} onDelete={() => remove(p.count!)} />}
                </li>
              ))}
            </ul>
          </Card>
          {!all && list.length > 8 && <Button variant="soft" onClick={() => setAll(true)}>Alle {list.length} anzeigen</Button>}
        </>
      )}
      {edit && <MiteForm colony={colony} item={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={state.reload} />}
    </>
  )
}

function MiteForm({ colony, item, onClose, onSaved }: { colony: Colony; item: MiteCount | null; onClose: () => void; onSaved: () => void }) {
  const { f, set } = useForm({ date: item?.counted_on ?? isoDay(), mites: numText(item?.mites), days: numText(item?.days ?? 3), note: item?.note ?? '' })
  const draft = useRef(crypto.randomUUID())
  const mites = Number(f.mites.replace(',', '.')), days = Number(f.days.replace(',', '.'))
  const result = f.mites.trim() && mites >= 0 && days >= 1 ? perDay(mites, days) : null
  const save = async () => {
    const row = { counted_on: f.date, mites: requireNum(f.mites, 'Gezählte Milben', { min: 0, max: 20000, int: true }), days: requireNum(f.days, 'Tage', { min: 1, max: 60, int: true }), note: orNull(f.note) }
    let done: 'sent' | 'queued' = 'sent'
    if (item) await q(supabase.from('mite_counts').update(row).eq('id', item.id))
    else done = await saveOrQueue([{ id: draft.current, kind: 'insert', table: 'mite_counts', rows: [{ id: draft.current, colony_id: colony.id, ...row }], label: `Milbenzählung ${colony.name}, ${fmtDate(f.date)}` }])
    toast(done === 'sent' ? 'Zählung gespeichert' : QUEUED)
    onSaved()
  }
  return (
    <FormModal title={item ? 'Zählung bearbeiten' : 'Milben zählen'} onSave={save} onClose={onClose}>
      <TextField label="Gezählt am" type="date" required value={f.date} onChange={set('date')} />
      <div className="grid grid-cols-2 gap-4">
        <TextField label="Gezählte Milben" decimal required value={f.mites} onChange={set('mites')} />
        <TextField label="Windel lag" decimal required suffix="Tage" value={f.days} onChange={set('days')} />
      </div>
      <p className="rounded-xl bg-honey-100 p-3 font-bold" aria-live="polite">{result === null || Number.isNaN(result) ? 'Der Wert pro Tag wird ausgerechnet.' : `Das sind ${fmtNum(result, 1)} Milben pro Tag.`}</p>
      <TextField label="Notiz" maxLength={500} placeholder="z. B. während der Behandlung" value={f.note} onChange={set('note')} />
    </FormModal>
  )
}

// ------------------------------------------------------------ Königin
const loadQueens = (colonyId: string) => cached(`queens/${colonyId}`,
  () => q<QueenChange[]>(supabase.from('queen_changes').select('*').eq('colony_id', colonyId).order('changed_on', { ascending: false }).order('created_at', { ascending: false }).limit(100)),
  async () => (await readCache<QueenChange[]>('recentQueens'))?.filter((x) => x.colony_id === colonyId))

export function Queen({ colony, onChanged }: { colony: Colony; onChanged: () => void }) {
  const { add: own, mayEdit } = useContext(Access)
  const state = useLoad(() => loadQueens(colony.id), [colony.id])
  useOnSynced(state.reload)
  const { ops } = useSync()
  const waiting = ops.flatMap((o) => (o.kind === 'insert' && o.table === 'queen_changes' ? (o.rows as QueenChange[]) : [])).filter((x) => x.colony_id === colony.id)
  const [edit, setEdit] = useState<QueenChange | 'new' | null>(null)
  const { run } = useAction()
  const saved = () => { state.reload(); onChanged() }
  const remove = async (x: QueenChange) => {
    if (!(await confirmAction('Umweiselung löschen?', `Der Eintrag vom ${fmtDate(x.changed_on)} wird entfernt. Prüfe danach das Königinnenjahr beim Volk.`))) return
    if (await run(() => q(supabase.from('queen_changes').delete().eq('id', x.id)))) { toast('Umweiselung gelöscht'); saved() }
  }
  return (
    <>
      {own && <Button full onClick={() => setEdit('new')}><LuPlus className="size-5" /> Umweiselung eintragen</Button>}
      <Loaded state={state} text="Königinnen werden geladen …">
        {(rows) => {
          const list = [...waiting.filter((w) => !rows.some((x) => x.id === w.id)), ...rows].sort((a, b) => b.changed_on.localeCompare(a.changed_on))
          return (
            <>
              <Card>
                <p className="text-ink-soft">Aktuelle Königin</p>
                <p className="text-2xl font-black"><QueenYear year={list[0] ? list[0].queen_year : colony.queen_year} /></p>
                <p className="text-ink-soft">{list[0] ? `Eingesetzt am ${fmtDate(list[0].changed_on)}` : 'Bisher keine Umweiselung eingetragen'}</p>
              </Card>
              {list.length > 0 && (
                <Card className="py-1!">
                  <ul>
                    {list.map((x) => (
                      <li key={x.id} className="flex items-center gap-3 border-b border-honey-200 py-3 last:border-0">
                        <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                          <p className="font-extrabold">Umgeweiselt am {fmtDate(x.changed_on)}</p>
                          <p>Neue Königin{x.queen_year ? ' ' : ', Jahr '}<QueenYear year={x.queen_year} />{x.origin && `, ${x.origin}`}</p>
                          {x.note && <p className="whitespace-pre-line text-ink-soft">{x.note}</p>}
                          <Author by={x.created_by} />
                        </div>
                        {waiting.some((w) => w.id === x.id) ? <Waiting /> : mayEdit(x.created_by) && <Actions what={`Umweiselung vom ${fmtDate(x.changed_on)}`} onEdit={() => setEdit(x)} onDelete={() => remove(x)} />}
                      </li>
                    ))}
                  </ul>
                </Card>
              )}
            </>
          )
        }}
      </Loaded>
      {edit && <QueenForm colony={colony} item={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={saved} />}
    </>
  )
}

function QueenForm({ colony, item, onClose, onSaved }: { colony: Colony; item: QueenChange | null; onClose: () => void; onSaved: () => void }) {
  const thisYear = new Date().getFullYear()
  const { f, set } = useForm({ date: item?.changed_on ?? isoDay(), year: item ? String(item.queen_year ?? '') : String(thisYear), origin: item?.origin ?? '', note: item?.note ?? '' })
  const draft = useRef(crypto.randomUUID())
  const save = async () => {
    const row = { changed_on: f.date, queen_year: requireNum(f.year, 'Schlupfjahr', { min: 2000, max: thisYear, int: true }), origin: orNull(f.origin), note: orNull(f.note) }
    let done: 'sent' | 'queued' = 'sent'
    if (item) await q(supabase.from('queen_changes').update(row).eq('id', item.id))
    else done = await saveOrQueue([{ id: draft.current, kind: 'insert', table: 'queen_changes', rows: [{ id: draft.current, colony_id: colony.id, ...row }], label: `Umweiselung ${colony.name}, ${fmtDate(f.date)}` }])
    toast(done === 'sent' ? 'Umweiselung gespeichert' : QUEUED)
    onSaved()
  }
  return (
    <FormModal title={item ? 'Umweiselung bearbeiten' : 'Umweiselung eintragen'} onSave={save} onClose={onClose}>
      <TextField label="Umgeweiselt am" type="date" required value={f.date} onChange={set('date')} />
      <TextField label="Schlupfjahr der neuen Königin" decimal required hint="Danach richtet sich die Zeichnungsfarbe. Das Volk übernimmt das Jahr." value={f.year} onChange={set('year')} />
      <TextField label="Herkunft" maxLength={200} placeholder="z. B. eigene Nachzucht, Züchter, Linie" value={f.origin} onChange={set('origin')} />
      <TextArea label="Notiz" rows={2} maxLength={1000} hint="Zum Beispiel Grund, Zusetzmethode oder Zeichennummer" value={f.note} onChange={set('note')} />
    </FormModal>
  )
}
