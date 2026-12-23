import { useContext, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { LuBellPlus, LuCloudUpload, LuArchive, LuArchiveRestore, LuArrowUp, LuChevronDown, LuClock, LuFileText, LuMinus, LuPencil, LuPlus, LuTrash2, LuX } from 'react-icons/lu'
import { useMe } from '../lib/auth'
import { escapeDays, escapeLate, loadApiaries, loadColonies, loadColoniesOf, loadSitesOf, sortColonies } from '../lib/colonies'
import { cached, QUEUED, readCache, saveOrQueue, useOnSynced, useSync, withPending } from '../lib/offline'
import { q, removeImages, uploadImage, useLoad } from '../lib/data'
import { changeText } from '../lib/changes'
import { fmtDate, fmtKg, fmtNum, isoDay, numText, orNull, parseNum, requireNum, UserError } from '../lib/format'
import { Link, navigate } from '../lib/router'
import { loadVarroa, toPoints, yearAgo } from '../lib/varroa'
import { loadShares, shareName, useShares, viewing } from '../lib/shares'
import type { Share } from '../lib/shares'
import { supabase } from '../lib/supabase'
import { BROOD, FORMATION, HIVE_ITEMS, INSERT_COLOR, INSERTS, REASONS, SINCE, STRENGTH, SWARM, TEMPER } from '../lib/types'
import type { Apiary, Colony, Harvest, HiveChange, Insert, Inspection } from '../lib/types'
import { Badge, Button, Card, Check, confirmAction, cx, Empty, FilePick, FormModal, Loaded, Modal, Photo, Select, Tabs, TextArea, TextField, toast, useAction, useForm } from '../components/ui'
import { Page } from '../components/Layout'
import { Toggle } from '../components/Toggle'
import { MiteSpark } from '../components/MiteSpark'
import { colonyKind, Hive, QueenYear } from '../components/Hive'
import { ColonyForm, ColonyStatus } from './Colonies'
import { Access, Author } from './HiveAccess'
import type { HiveAccess } from './HiveAccess'
import { HarvestToStore } from './HoneyStore'
import type { HarvestInfo } from './HoneyStore'
import { PdfExport } from './PdfExport'
import { Queen, Varroa } from './HiveHealth'
import { RemindField, ReminderForm, remindOp } from './Reminders'

export function ColonyDetail({ id }: { id: string }) {
  const { me, canAdmin, isAdmin, isGlobal } = useMe()
  const state = useLoad(async () => {
    const [mine, apiaries] = await Promise.all([loadColonies(me.id), loadApiaries(me.id)])
    const found = mine.find((c) => c.id === id)
    if (found) return { colony: found, family: mine, apiaries, share: null as Share | null }
    for (const share of (await loadShares()).filter((s) => s.direction === 'in' && s.accepted)) {
      const family = await loadColoniesOf(share.user_id!)
      const theirs = family.find((c) => c.id === id)
      if (theirs) return { colony: theirs, family, apiaries: share.show_sites ? await loadSitesOf(share.user_id!) : [] as Apiary[], share }
    }
    // Volk eines anderen Mitglieds (nur für Admins lesbar)
    if (canAdmin && !isAdmin) throw new UserError('Dieses Volk gehört nicht dir. Schalte im Profilmenü den Admin-Modus ein, um es anzusehen.')
    const colony = await q<Colony>(supabase.from('colony_overview').select('*').eq('id', id).single())
    const family = await q<Colony[]>(supabase.from('colony_overview').select('*').eq('owner_id', colony.owner_id).order('name'))
    return { colony, family, apiaries: [] as Apiary[], share: null } // Standorte sind privat
  }, [id, me.id, canAdmin, isAdmin])
  useOnSynced(state.reload)
  const [dialog, setDialog] = useState<'edit' | 'archive' | 'pdf' | 'remind' | null>(null)
  const [tab, setTab] = useState<'durchsicht' | 'varroa' | 'koenigin' | 'ernte'>('durchsicht')
  const [start, setStart] = useState(false)
  const { run } = useAction()
  const { ops } = useSync()
  const colony = state.data?.colony
  const own = colony?.owner_id === me.id
  const share = state.data?.share ?? null
  const editable = own || isGlobal // Grunddaten; die Stockkarte dürfen auch Mitarbeitende ausfüllen
  const shares = useShares()
  const access: HiveAccess = {
    add: editable || share !== null,
    mayEdit: (by) => editable || (share !== null && by === me.id),
    author: (by) => (!by || by === colony?.owner_id ? null : by === me.id ? 'dir' : shareName(shares.data?.find((s) => s.user_id === by) ?? { name: null, email: 'einer anderen Person' })),
  }
  const mites = useLoad(async () => (colony ? await loadVarroa(colony.id).then((v) => toPoints(v.counts, v.inspections).points.filter((p) => p.date >= yearAgo())) : []), [colony?.id, tab])
  const back = colony && !own && !share ? { to: `/verwaltung/${colony.owner_id}`, label: 'Mitglied' } : { to: '/voelker', label: 'Völker' }

  const restore = async () => {
    if (await run(() => q(supabase.from('colonies').update({ status: 'active', archive_reason: null, archived_at: null }).eq('id', id)))) {
      toast('Volk ist wieder aktiv')
      state.reload()
    }
  }
  const promote = async (c: Colony) => {
    if (!(await confirmAction('Zum Wirtschaftsvolk machen?', `„${c.name}“ zählt dann als Wirtschaftsvolk. Muttervolk und Stockkarte bleiben erhalten. Unter „Bearbeiten“ kannst du das wieder ändern.`, 'Ja, ändern', 'primary'))) return
    if (await run(() => q(supabase.from('colonies').update({ is_split: false }).eq('id', id).select().single()))) { toast(`${c.name} ist jetzt ein Wirtschaftsvolk`); state.reload() }
  }
  return (
    <Page title={colony?.name ?? 'Volk'} back={back} action={colony && editable && (
      <div className="flex gap-2">
        <Button onClick={() => setDialog('edit')}><LuPencil className="size-5" /> Bearbeiten</Button>
        {colony.status === 'active'
          ? <Button onClick={() => setDialog('archive')}><LuArchive className="size-5" /> Auflösen</Button>
          : <Button onClick={restore}><LuArchiveRestore className="size-5" /> Reaktivieren</Button>}
      </div>
    )}>
      <Loaded state={state} text="Volk wird geladen …">
        {({ colony: stored, family, apiaries }) => {
          const c = withPending([stored], ops)[0]
          if (own) viewing.current = null
          else if (share) viewing.current = share.user_id
          const parent = family.find((x) => x.id === c.parent_colony_id)
          const splits = family.filter((x) => x.parent_colony_id === c.id)
          const joined = family.filter((x) => x.merged_into === c.id), into = family.find((x) => x.id === c.merged_into)
          return (
            <Access.Provider value={access}>
              {share && <p className="rounded-xl bg-honey-100 p-3 font-bold">Volk von {shareName(share)}. Du füllst die Stockkarte mit aus. Grunddaten wie Name, Zargen und Standort ändert nur der Besitzer.</p>}
              {!own && !share && <p className="rounded-xl bg-honey-100 p-3 font-bold">Volk eines anderen Mitglieds. {editable ? 'Als Global Admin kannst du es bearbeiten.' : 'Du kannst es nur ansehen.'}</p>}
              {access.add && c.status === 'active' && <Button full onClick={() => { setTab('durchsicht'); setStart(true) }}><LuPlus className="size-5" /> Durchsicht eintragen</Button>}
              <section className={cx('min-w-0 overflow-hidden rounded-2xl ring-2', colonyKind(c).tile)}>
                <p className={cx('px-4 py-2 text-lg font-extrabold sm:px-5', colonyKind(c).band)}>{colonyKind(c).label}</p>
                <div className="p-4 sm:p-5">
                <div className="flex items-end gap-4 sm:gap-5">
                <Hive colony={c} className="w-20 shrink-0 sm:w-28" />
                <div className="min-w-0 flex-1 self-start">
                  <div className="mb-2 flex flex-wrap gap-1.5"><ColonyStatus colony={c} /></div>
                  <Facts rows={[
                    ['Standort', apiaries.find((a) => a.id === c.apiary_id)?.name], ['Zargen', c.boxes], ['Honigräume', c.honey_supers], ['Königin', <QueenYear key="q" year={c.queen_year} />],
                    ['Absperrgitter', c.queen_excluder && c.queen_excluder_since && `seit ${fmtDate(c.queen_excluder_since)}`],
                    ['Bildung', c.formation_type && FORMATION[c.formation_type]],
                    ['Wirtschaftsvolk', c.promoted_on && `seit ${fmtDate(c.promoted_on)}`],
                    ['Muttervolk', parent && <Link key="p" className="underline" to={`/voelker/${parent.id}`}>{parent.name}</Link>],
                    ['Ableger', splits.length > 0 && splits.map((s, i) => <span key={s.id}>{i > 0 && ', '}<Link className="underline" to={`/voelker/${s.id}`}>{s.name}</Link></span>)],
                    ['Aufgenommen', joined.length > 0 && joined.map((s, i) => <span key={s.id}>{i > 0 && ', '}<Link className="underline" to={`/voelker/${s.id}`}>{s.name}</Link></span>)],
                    ['Vereinigt mit', into && <Link key="v" className="underline" to={`/voelker/${into.id}`}>{into.name}</Link>],
                    ['Archiviert am', c.archived_at && fmtDate(c.archived_at)],
                  ]} />
                </div>
                </div>
                {editable && c.status === 'active' && <Inserts colony={c} onChanged={state.reload} />}
                {editable && c.status === 'active' && c.is_split && <Button variant="ghost" className="mt-2 -ml-2 px-2!" onClick={() => promote(c)}><LuArrowUp className="size-5" /> Zum Wirtschaftsvolk machen</Button>}
                {tab !== 'varroa' && mites.data && (
                  <button type="button" onClick={() => setTab('varroa')} aria-label="Varroa-Verlauf öffnen" className="mt-4 block w-full max-w-md rounded-xl border-t border-honey-200 pt-3 text-left"><MiteSpark points={mites.data} colony={c} /></button>
                )}
                </div>
              </section>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-2xl font-extrabold">Stockkarte</h2>
                {(own || share) && (
                  <div className="flex flex-wrap gap-2">
                    {own && <Button variant="soft" onClick={() => setDialog('remind')}><LuBellPlus className="size-5" /> Erinnern</Button>}
                    <Button variant="soft" onClick={() => setDialog('pdf')}><LuFileText className="size-5" /> Als PDF</Button>
                  </div>
                )}
              </div>
              <Tabs label="Stockkarte" tabs={{ durchsicht: 'Durchsicht', varroa: 'Varroa', koenigin: 'Königin', ernte: 'Honigernte' }} value={tab} onChange={setTab} />
              {tab === 'durchsicht' ? <Inspections colonyId={c.id} colonyName={c.name} ownerId={c.owner_id} canAdjust={editable} onColonyChanged={state.reload} start={start} onStarted={() => setStart(false)} button={c.status !== 'active'} />
                : tab === 'varroa' ? <Varroa colony={c} /> : tab === 'koenigin' ? <Queen colony={c} onChanged={state.reload} /> : <Harvests colonyId={c.id} mine={c.owner_id === me.id} />}
              {dialog === 'edit' && (
                <ColonyForm colony={c} split={c.is_split} parents={family} onClose={() => setDialog(null)} onSaved={state.reload} />
              )}
              {dialog === 'remind' && <ReminderForm item={null} colonies={family} colonyId={c.id} onClose={() => setDialog(null)} onSaved={() => undefined} />}
              {dialog === 'pdf' && <PdfExport colonies={[c]} family={family} owner={share ? shareName(share) : undefined} onClose={() => setDialog(null)} />}
              {dialog === 'archive' && <ArchiveDialog colony={c} others={sortColonies(family.filter((x) => x.status === 'active' && x.id !== c.id))} onClose={() => setDialog(null)} onArchived={state.reload} />}
            </Access.Provider>
          )
        }}
      </Loaded>
    </Page>
  )
}

/** Absperrgitter und Bienenflucht mit einem Tipp an- und abwählen, auch ohne Empfang */
function Inserts({ colony, onChanged }: { colony: Colony; onChanged: () => Promise<void> }) {
  const { busy, run } = useAction()
  const days = escapeDays(colony), late = escapeLate(colony)
  const toggle = (key: Insert) => run(async () => {
    const on = !colony[key]
    const result = await saveOrQueue([{ id: crypto.randomUUID(), kind: 'update', table: 'colonies', key: colony.id, values: { [key]: on, [SINCE[key]]: on ? isoDay() : null }, label: `${INSERTS[key]} ${on ? 'eingelegt' : 'entfernt'}, ${colony.name}` }])
    toast(result === 'queued' ? QUEUED : `${INSERTS[key]} ${on ? 'eingelegt' : 'entfernt'}`)
    await onChanged()
  })
  return (
    <div className="mt-4 max-w-md">
      <div className="-mx-2 flex flex-wrap gap-2 [&>button]:min-w-[9.2rem]" role="group" aria-label="Im Volk eingelegt">
        {(Object.keys(INSERTS) as Insert[]).map((key) => <Toggle key={key} color={INSERT_COLOR[key]} on={Boolean(colony[key])} onClick={() => { if (!busy) toggle(key) }}>{INSERTS[key]}</Toggle>)}
      </div>
      {days !== null && (
        <p className={cx('mt-2 flex gap-2 rounded-xl p-3 font-bold', late ? 'bg-alarm text-white' : 'bg-peach text-peach-ink')}>
          <LuClock className="mt-0.5 size-5 shrink-0" aria-hidden />
          {late ? `Die Bienenflucht liegt schon ${days} Tage. Nimm sie heraus.` : `Bienenflucht eingelegt am ${fmtDate(colony.bee_escape_since ?? isoDay())}. Nach zwei Tagen erinnert dich die App.`}
        </p>
      )}
    </div>
  )
}

function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 [&_dt]:text-ink-soft">
      {rows.filter(([, v]) => v !== null && v !== undefined && v !== false && v !== '').map(([k, v]) => (
        <div key={k} className="contents"><dt>{k}</dt><dd className="font-bold [overflow-wrap:anywhere]">{v}</dd></div>
      ))}
    </dl>
  )
}

const QUEEN_LEFT = { target: 'die des anderen Volkes', source: 'die dieses Volkes', unknown: 'Noch offen' }
function ArchiveDialog({ colony, others, onClose, onArchived }: { colony: Colony; others: Colony[]; onClose: () => void; onArchived: () => void }) {
  const own = useMe().me.id === colony.owner_id
  const [reason, setReason] = useState('dissolved')
  const { busy, run } = useAction()
  const { f, set } = useForm({ target: '', date: isoDay(), boxes: '0', queen: 'target' })
  const merge = reason === 'merged', target = others.find((c) => c.id === f.target)
  const archive = async () => {
    if (merge) {
      const ok = await run(async () => {
        if (!target) throw new UserError('Wähle aus, mit welchem Volk du es vereinigt hast.')
        await q(supabase.rpc('merge_colonies', { _source: colony.id, _target: target.id, _on: f.date, _boxes: requireNum(f.boxes || '0', 'Zargen', { max: 20, int: true }), _queen: f.queen }))
      })
      if (ok) { toast(`Mit ${target!.name} vereinigt`); onClose(); navigate(`/voelker/${target!.id}`, true) }
      return
    }
    const ok = await run(() => q(supabase.from('colonies')
      .update({ status: 'archived', archive_reason: reason, archived_at: new Date().toISOString() }).eq('id', colony.id).select().single()))
    if (ok) { toast('Volk archiviert'); onClose(); onArchived() }
  }
  const remove = async () => {
    if (!(await confirmAction('Endgültig löschen?', `„${colony.name}“ wird samt Stockkarte, Ernten und Fotos gelöscht, auch die Nachweise über Behandlungen, die du 5 Jahre aufbewahren musst. Das lässt sich nicht rückgängig machen.`, 'Endgültig löschen'))) return
    const ok = await run(async () => {
      const rows = await q<{ photos: string[] }[]>(supabase.from('hive_inspections').select('photos').eq('colony_id', colony.id))
      await q(supabase.from('colonies').delete().eq('id', colony.id))
      await removeImages('hive-photos', rows.flatMap((r) => r.photos))
    })
    if (ok) { toast('Volk gelöscht'); navigate(own ? '/voelker' : `/verwaltung/${colony.owner_id}`, true) }
  }
  return (
    <Modal title="Volk auflösen" onClose={onClose}>
      <div className="grid gap-4">
        <Select label="Grund" options={others.length ? REASONS : { dissolved: REASONS.dissolved, lost: REASONS.lost }} value={reason} onChange={setReason} />
        {merge && (
          <>
            <Select label="Vereinigt mit" options={Object.fromEntries(others.map((c) => [c.id, c.name]))} empty="Bitte wählen" value={f.target} onChange={set('target')} />
            <div className="grid grid-cols-2 gap-4">
              <TextField label="Datum" type="date" required value={f.date} onChange={set('date')} />
              <TextField label="Zargen dazu" decimal value={f.boxes} onChange={set('boxes')} />
            </div>
            <Select label="Welche Königin bleibt?" options={target ? { ...QUEEN_LEFT, target: `Königin aus ${target.name}`, source: `Königin aus ${colony.name}` } : QUEEN_LEFT} value={f.queen} onChange={set('queen')} />
          </>
        )}
        <p className="text-ink-soft">{merge ? 'Auf beiden Stockkarten entsteht ein Eintrag. Dieses Volk kommt ins Archiv, seine Aufzeichnungen bleiben erhalten.' : 'Im Archiv bleibt die Stockkarte erhalten, und du kannst das Volk wieder aktivieren.'}</p>
        <Button full busy={busy} onClick={archive}>{merge ? 'Vereinigen' : 'Archivieren'}</Button>
        <Button full variant="ghost" disabled={busy} className="text-alarm!" onClick={remove}>Stattdessen endgültig löschen</Button>
      </div>
    </Modal>
  )
}

function Entry({ date, by, own, waiting, onEdit, onDelete, children }: { date: string; by?: string | null; own: boolean; waiting: boolean; onEdit: () => void; onDelete: () => void; children: ReactNode }) {
  return (
    <li className="relative pl-7">
      <span aria-hidden className="absolute bottom-[-1rem] left-[0.55rem] top-7 w-0.5 bg-honey-300" />
      <svg aria-hidden viewBox="0 0 20 22" className="absolute left-0 top-5 w-5"><path d="M10 1l9 5v10l-9 5-9-5V6z" className="fill-honey-400" /></svg>
      <Card>
        <div className="flex items-center gap-2">
          <h3 className="flex-1 text-xl font-extrabold">{fmtDate(date)}</h3>
          {waiting && <Badge><LuCloudUpload className="size-4" /> Wartet auf Empfang</Badge>}
          {own && !waiting && (
            <div className="-my-2 -mr-2 flex">
              <Button variant="ghost" className="px-0!" label="Bearbeiten" onClick={onEdit}><LuPencil className="size-5" /></Button>
              <Button variant="ghost" className="px-0!" label="Löschen" onClick={onDelete}><LuTrash2 className="size-5" /></Button>
            </div>
          )}
        </div>
        <Author by={by} />
        <div className="mt-2 grid gap-3">{children}</div>
      </Card>
    </li>
  )
}

// ------------------------------------------------------------ Durchsicht
/** Leere Felder für Einträge, die noch nicht vom Server zurückgekommen sind */
const NOTHING = {
  weather: null, queen_seen: false, eggs_seen: false, brood_seen: false, brood_pattern: null, food_stores_kg: null, colony_strength: null, temperament: null,
  comb_occupancy: null, swarm_mood: null, varroa_per_day: null, varroa_treatment: null, actions: null, notes: null, photos: [] as string[], changes: [] as HiveChange[],
}

function Inspections({ colonyId, colonyName, ownerId, canAdjust, onColonyChanged, start, onStarted, button }: { colonyId: string; colonyName: string; ownerId: string; canAdjust: boolean; onColonyChanged: () => void; start: boolean; onStarted: () => void; button: boolean }) {
  const { add: own, mayEdit } = useContext(Access)
  const [limit, setLimit] = useState(15)
  const state = useLoad(() => cached(`inspections/${colonyId}/${limit}`,
    () => q<Inspection[]>(supabase.from('hive_inspections').select('*').eq('colony_id', colonyId)
      .order('inspected_on', { ascending: false }).order('created_at', { ascending: false }).limit(limit + 1)),
    async () => (await readCache<Inspection[]>('recentInspections'))?.filter((i) => i.colony_id === colonyId)), [colonyId, limit])
  useOnSynced(state.reload)
  const { ops } = useSync()
  const waiting = ops.flatMap((o) => (o.kind === 'inspections' ? (o.rows as Inspection[]) : [])).filter((i) => i.colony_id === colonyId).map((i) => ({ ...NOTHING, ...i }))
  const [edit, setEdit] = useState<Inspection | 'new' | null>(null)
  // Der Knopf dafür steht ganz oben auf der Seite, gleich unter dem Namen
  useEffect(() => { if (start) { setEdit('new'); onStarted() } }, [start]) // eslint-disable-line react-hooks/exhaustive-deps
  const { run } = useAction()
  const remove = async (i: Inspection) => {
    if (!(await confirmAction('Durchsicht löschen?', `Der Eintrag vom ${fmtDate(i.inspected_on)} wird mit allen Fotos entfernt.`))) return
    const ok = await run(async () => {
      await q(supabase.from('hive_inspections').delete().eq('id', i.id))
      await removeImages('hive-photos', i.photos)
    })
    if (ok) { toast('Durchsicht gelöscht'); state.reload() }
  }
  return (
    <>
      {own && button && <Button full onClick={() => setEdit('new')}><LuPlus className="size-5" /> Durchsicht eintragen</Button>}
      <Loaded state={state} text="Durchsichten werden geladen …">
        {(saved) => { const list = [...waiting.filter((w) => !saved.some((x) => x.id === w.id)), ...saved]; return list.length ? (
          <ol className="grid gap-4">
            {list.slice(0, limit).map((i) => {
              const seen = [i.queen_seen && 'Königin gesehen', i.eggs_seen && 'Stifte', i.brood_seen && 'Brut'].filter(Boolean) as string[]
              return (
                <Entry key={i.id} date={i.inspected_on} by={i.created_by} own={mayEdit(i.created_by)} waiting={waiting.some((w) => w.id === i.id)} onEdit={() => setEdit(i)} onDelete={() => remove(i)}>
                  <div className="flex flex-wrap gap-1.5">
                    {seen.map((s) => <Badge key={s} tone="green">{s}</Badge>)}
                    {i.swarm_mood && i.swarm_mood !== 'keine' && <Badge tone="red">{SWARM[i.swarm_mood]}</Badge>}
                  </div>
                  <Changes list={i.changes} />
                  <Facts rows={[
                    ['Wetter', i.weather], ['Brutbild', i.brood_pattern && BROOD[i.brood_pattern]],
                    ['Futtervorrat', i.food_stores_kg !== null && fmtKg(i.food_stores_kg)],
                    ['Volksstärke', i.colony_strength && STRENGTH[i.colony_strength]],
                    ['Besetzte Waben', i.comb_occupancy], ['Sanftmut', i.temperament && TEMPER[i.temperament]],
                    ['Schwarmstimmung', i.swarm_mood === 'keine' && SWARM.keine],
                    ['Varroa', i.varroa_per_day !== null && `${fmtNum(i.varroa_per_day, 1)} Milben pro Tag`],
                    ['Behandlung', i.varroa_treatment], ['Maßnahmen', i.actions],
                  ]} />
                  {i.notes && <p className="max-w-prose whitespace-pre-line [overflow-wrap:anywhere]">{i.notes}</p>}
                  {i.photos.length > 0 && <Gallery photos={i.photos} date={i.inspected_on} />}
                </Entry>
              )
            })}
            {list.length > limit && <Button variant="soft" onClick={() => setLimit(limit + 15)}>Ältere anzeigen</Button>}
          </ol>
        ) : <Empty title="Noch keine Durchsicht" text={own ? 'Trage nach dem nächsten Blick ins Volk ein, was du gesehen hast.' : 'Zu diesem Volk gibt es noch keine Einträge.'} /> }}
      </Loaded>
      {edit && <InspectionForm canAdjust={canAdjust} ownerId={ownerId} colonyId={colonyId} colonyName={colonyName} item={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={state.reload} onColonyChanged={onColonyChanged} />}
    </>
  )
}

function Changes({ list }: { list: HiveChange[] }) {
  if (!list.length) return null
  return (
    <div className="grid gap-2 rounded-xl bg-honey-50 p-3 sm:grid-cols-2">
      {(['in', 'out'] as const).map((dir) => {
        const part = list.filter((c) => c.dir === dir)
        const Icon = dir === 'in' ? LuPlus : LuMinus
        return part.length > 0 && (
          <div key={dir}>
            <h4 className="font-extrabold">{dir === 'in' ? 'Hinzugefügt' : 'Entnommen'}</h4>
            <ul>
              {part.map((c, i) => (
                <li key={i} className="flex items-start gap-1.5 [overflow-wrap:anywhere]"><Icon className={`mt-1 size-4 shrink-0 ${dir === 'in' ? 'text-leaf' : 'text-alarm'}`} aria-hidden /> {changeText(c)}</li>
              ))}
            </ul>
          </div>
        )
      })}
    </div>
  )
}

export interface ChangeRow { key: string; dir: 'in' | 'out'; item: string; qty: string; note: string }

/** Prüft die Zeilen und wandelt sie in das gespeicherte Format um */
export const readChanges = (rows: ChangeRow[]) => rows.map((r): HiveChange => {
  if (!r.item) throw new UserError('Bitte wähle bei „Hinzugefügt und entnommen“ aus, was es war.')
  const { many, unit } = HIVE_ITEMS[r.item]
  if (r.item === 'sonstiges' && !r.note.trim()) throw new UserError('Bitte schreibe bei „Sonstiges“ dazu, was es war.')
  return { dir: r.dir, item: r.item, qty: requireNum(r.qty, many, { min: unit === 'kg' ? 0.01 : 1, max: 999, int: unit === 'Stück' }), note: orNull(r.note) }
})

export function ChangeRows({ rows, setRows }: { rows: ChangeRow[]; setRows: (rows: ChangeRow[]) => void }) {
  const patch = (key: string, part: Partial<ChangeRow>) => setRows(rows.map((r) => (r.key === key ? { ...r, ...part } : r)))
  const add = (dir: 'in' | 'out') => setRows([...rows, { key: crypto.randomUUID(), dir, item: '', qty: '1', note: '' }])
  const options = Object.fromEntries(Object.entries(HIVE_ITEMS).map(([k, v]) => [k, v.many]))
  return (
    <fieldset className="grid gap-3">
      <legend className="mb-2 font-bold">Hinzugefügt und entnommen</legend>
      {rows.map((r) => (
        <div key={r.key} className="grid gap-3 rounded-2xl bg-white p-3 ring-1 ring-honey-200">
          <div className="flex items-center justify-between">
            <Badge tone={r.dir === 'in' ? 'green' : 'red'}>{r.dir === 'in' ? <LuPlus className="size-4" /> : <LuMinus className="size-4" />} {r.dir === 'in' ? 'Hinzugefügt' : 'Entnommen'}</Badge>
            <Button variant="ghost" className="px-0!" label="Zeile entfernen" onClick={() => setRows(rows.filter((x) => x.key !== r.key))}><LuTrash2 className="size-5" /></Button>
          </div>
          <div className="grid grid-cols-[minmax(0,1fr)_7.5rem] gap-3">
            <Select label="Was" options={options} empty="Bitte wählen" value={r.item} onChange={(item) => patch(r.key, { item })} />
            <TextField label="Menge" decimal suffix={r.item ? HIVE_ITEMS[r.item].unit : undefined} value={r.qty} onChange={(qty) => patch(r.key, { qty })} />
          </div>
          {r.item && <TextField label={r.item === 'sonstiges' ? 'Was genau?' : 'Anmerkung'} maxLength={100} placeholder={r.item === 'sonstiges' ? undefined : 'z. B. aus Volk 3'} value={r.note} onChange={(note) => patch(r.key, { note })} />}
        </div>
      ))}
      <div className="grid grid-cols-2 gap-3">
        <Button variant="soft" className="px-2!" disabled={rows.length >= 30} onClick={() => add('in')}><LuPlus className="size-5" /> Hinzugefügt</Button>
        <Button variant="soft" className="px-2!" disabled={rows.length >= 30} onClick={() => add('out')}><LuMinus className="size-5" /> Entnommen</Button>
      </div>
    </fieldset>
  )
}

function Gallery({ photos, date }: { photos: string[]; date: string }) {
  const [open, setOpen] = useState<string | null>(null)
  const alt = `Foto der Durchsicht vom ${fmtDate(date)}`
  return (
    <div className="flex flex-wrap gap-2">
      {photos.map((p) => (
        <button key={p} type="button" onClick={() => setOpen(p)} aria-label={`${alt} vergrößern`}>
          <Photo bucket="hive-photos" path={p} alt={alt} className="size-24 rounded-xl" />
        </button>
      ))}
      {open && <Modal title={fmtDate(date)} onClose={() => setOpen(null)}><Photo bucket="hive-photos" path={open} alt={alt} className="min-h-40 w-full rounded-xl" /></Modal>}
    </div>
  )
}

/** Klappt selten gebrauchte Felder ein. Zugeklappt bleiben sie im Formular, eingetragene Werte gehen also nicht verloren. */
function More({ title, open, children }: { title: string; open: boolean; children: ReactNode }) {
  const [start] = useState(open)
  return (
    <details open={start} className="group rounded-2xl bg-white ring-1 ring-honey-200">
      <summary className="flex min-h-14 list-none items-center justify-between gap-3 px-4 text-lg font-bold [&::-webkit-details-marker]:hidden">{title}<LuChevronDown className="size-5 shrink-0 text-ink-soft group-open:rotate-180" aria-hidden /></summary>
      <div className="grid gap-4 px-4 pb-4">{children}</div>
    </details>
  )
}

function InspectionForm({ canAdjust, colonyId, colonyName, ownerId, item, onClose, onSaved, onColonyChanged }: {
  canAdjust: boolean; colonyId: string; colonyName: string; ownerId: string; item: Inspection | null; onClose: () => void; onSaved: () => void; onColonyChanged: () => void
}) {
  const { me } = useMe()
  const { f, setF, set } = useForm({
    date: item?.inspected_on ?? isoDay(), weather: item?.weather ?? '',
    queen: item?.queen_seen ?? false, eggs: item?.eggs_seen ?? false, brood: item?.brood_seen ?? false,
    pattern: item?.brood_pattern ?? '', food: numText(item?.food_stores_kg), strength: item?.colony_strength ?? '',
    temper: item?.temperament ?? '', combs: numText(item?.comb_occupancy), swarm: item?.swarm_mood ?? '',
    varroa: numText(item?.varroa_per_day), treatment: item?.varroa_treatment ?? '', actions: item?.actions ?? '', notes: item?.notes ?? '',
    photos: item?.photos ?? [],
  })
  const [rows, setRows] = useState<ChangeRow[]>(() => (item?.changes ?? []).map((c) => ({ key: crypto.randomUUID(), dir: c.dir, item: c.item, qty: numText(c.qty), note: c.note ?? '' })))
  const [adjust, setAdjust] = useState(true)
  const countsBoxes = canAdjust && rows.some((r) => r.item === 'zargen' || r.item === 'honigraeume')
  const [added, setAdded] = useState<string[]>([])
  const saved = useRef(false)
  const draft = useRef(crypto.randomUUID()) // gleiche id bei einem zweiten Versuch: kein doppelter Eintrag
  const [remind, setRemind] = useState({ days: '', title: 'Nächste Durchsicht' })
  const upload = useAction()

  const addPhotos = (files: File[]) => upload.run(async () => {
    for (const file of files.slice(0, 10 - f.photos.length)) {
      const path = await uploadImage('hive-photos', ownerId, file)
      setAdded((a: string[]) => [...a, path])
      setF((old) => ({ ...old, photos: [...old.photos, path] }))
    }
  })
  const save = async () => {
    const changes = readChanges(rows)
    const row = {
      changes, colony_id: colonyId, inspected_on: f.date, weather: orNull(f.weather),
      queen_seen: f.queen, eggs_seen: f.eggs, brood_seen: f.brood, brood_pattern: orNull(f.pattern),
      food_stores_kg: parseNum(f.food, 'Futtervorrat', { max: 200 }), colony_strength: orNull(f.strength), temperament: orNull(f.temper),
      comb_occupancy: parseNum(f.combs, 'Besetzte Waben', { max: 100, int: true }), swarm_mood: orNull(f.swarm),
      varroa_per_day: parseNum(f.varroa, 'Varroa'), varroa_treatment: orNull(f.treatment),
      actions: orNull(f.actions), notes: orNull(f.notes), photos: f.photos,
    }
    let result: 'sent' | 'queued' = 'sent'
    if (item) await q(supabase.from('hive_inspections').update(row).eq('id', item.id))
    else {
      result = await saveOrQueue([
        { id: draft.current, kind: 'inspections', rows: [{ id: draft.current, ...row }], adjust: adjust && countsBoxes, label: `Durchsicht ${colonyName}, ${fmtDate(f.date)}` },
        ...(remind.days ? [remindOp(remind.days, remind.title, f.date, colonyId)] : []),
      ])
    }
    await removeImages('hive-photos', [...(item?.photos ?? []), ...added].filter((p) => !f.photos.includes(p)))
    saved.current = true
    onSaved()
    if (!item && adjust && countsBoxes && result === 'sent') onColonyChanged()
    toast(result === 'sent' ? 'Durchsicht gespeichert' : QUEUED)
  }
  // Beim Abbrechen die gerade hochgeladenen Fotos wieder entfernen. FormModal ruft onClose auch nach dem Speichern auf.
  const close = () => { if (!saved.current) removeImages('hive-photos', added); onClose() }
  return (
    <FormModal title={item ? 'Durchsicht bearbeiten' : 'Durchsicht eintragen'} onSave={save} onClose={close}>
      <TextField label="Datum" type="date" required value={f.date} onChange={set('date')} />
      <div className="flex gap-2" role="group" aria-label="Weiselzustand">
        <Toggle on={f.eggs} onClick={() => set('eggs')(!f.eggs)}>Stifte</Toggle>
        <Toggle on={f.brood} onClick={() => set('brood')(!f.brood)}>Brut</Toggle>
        <Toggle on={f.queen} onClick={() => set('queen')(!f.queen)}>Königin</Toggle>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <TextField label="Futtervorrat" decimal suffix="kg" value={f.food} onChange={set('food')} />
        <Select label="Schwarmstimmung" options={SWARM} empty="Keine Angabe" value={f.swarm} onChange={set('swarm')} />
      </div>
      <TextArea label="Notizen" value={f.notes} onChange={set('notes')} />
      <More title="Volk genauer beschreiben" open={Boolean(item && (item.weather || item.brood_pattern || item.colony_strength || item.comb_occupancy !== null || item.temperament || item.varroa_per_day !== null || item.varroa_treatment || item.actions))}>
        <TextField label="Wetter" placeholder="z. B. sonnig, 18 °C" value={f.weather} onChange={set('weather')} />
        <div className="grid grid-cols-2 gap-4">
          <Select label="Volksstärke" options={STRENGTH} empty="Keine Angabe" value={f.strength} onChange={set('strength')} />
          <TextField label="Besetzte Waben" decimal value={f.combs} onChange={set('combs')} />
          <Select label="Brutbild" options={BROOD} empty="Keine Angabe" value={f.pattern} onChange={set('pattern')} />
          <Select label="Sanftmut" options={TEMPER} empty="Keine Angabe" value={f.temper} onChange={set('temper')} />
        </div>
        <TextField label="Varroa-Befall" decimal hint="Natürlicher Milbenfall pro Tag" value={f.varroa} onChange={set('varroa')} />
        {item?.varroa_treatment ? <TextField label="Varroa-Behandlung" value={f.treatment} onChange={set('treatment')} /> : <p className="text-sm text-ink-soft">Behandlungen trägst du im Reiter Varroa ein. Dort landen sie auch im Bestandsbuch.</p>}
        <TextArea label="Maßnahmen" rows={2} value={f.actions} onChange={set('actions')} />
      </More>
      <More title="Hinzugefügt und entnommen" open={rows.length > 0}>
        <ChangeRows rows={rows} setRows={setRows} />
        {!item && countsBoxes && <Check label="Zargen und Honigräume beim Volk gleich anpassen" checked={adjust} onChange={setAdjust} />}
      </More>
      <More title={f.photos.length ? `Fotos (${f.photos.length} von 10)` : 'Fotos'} open={f.photos.length > 0}>
        <div className="flex flex-wrap items-center gap-2">
          {f.photos.map((p) => (
            <div key={p} className="relative">
              <Photo bucket="hive-photos" path={p} alt="Ausgewähltes Foto" className="size-24 rounded-xl" />
              <button type="button" aria-label="Foto entfernen" onClick={() => set('photos')(f.photos.filter((x) => x !== p))}
                className="absolute right-0 top-0 flex size-11 items-center justify-center rounded-xl bg-ink/80 text-white"><LuX className="size-5" /></button>
            </div>
          ))}
          {f.photos.length < 10 && <FilePick label="Fotos hinzufügen" multiple busy={upload.busy} onFiles={addPhotos} />}
        </div>
      </More>
      {!item && ownerId === me.id && <RemindField days={remind.days} title={remind.title} onDays={(days) => setRemind({ ...remind, days })} onTitle={(title) => setRemind({ ...remind, title })} />}
    </FormModal>
  )
}

// ------------------------------------------------------------ Honigernte
function Harvests({ colonyId, mine }: { colonyId: string; mine: boolean }) {
  const { add: own, mayEdit } = useContext(Access)
  const state = useLoad(() => cached(`harvests/${colonyId}`,
    () => q<Harvest[]>(supabase.from('honey_harvests').select('*').eq('colony_id', colonyId)
      .order('harvested_on', { ascending: false }).order('created_at', { ascending: false })),
    async () => (await readCache<Harvest[]>('recentHarvests'))?.filter((h) => h.colony_id === colonyId)), [colonyId])
  useOnSynced(state.reload)
  const { ops } = useSync()
  const waiting = ops.flatMap((o) => (o.kind === 'insert' && o.table === 'honey_harvests' ? (o.rows as Harvest[]) : [])).filter((h) => h.colony_id === colonyId)
  const [edit, setEdit] = useState<Harvest | 'new' | null>(null)
  const [store, setStore] = useState<HarvestInfo | null>(null)
  const fresh = useRef<HarvestInfo | null>(null)
  const { run } = useAction()
  const remove = async (h: Harvest) => {
    if (!(await confirmAction('Ernte löschen?', `Der Eintrag vom ${fmtDate(h.harvested_on)} über ${fmtKg(h.amount_kg)} wird entfernt.`))) return
    if (await run(() => q(supabase.from('honey_harvests').delete().eq('id', h.id)))) { toast('Ernte gelöscht'); state.reload() }
  }
  return (
    <>
      {own && <Button full onClick={() => setEdit('new')}><LuPlus className="size-5" /> Ernte eintragen</Button>}
      <Loaded state={state} text="Ernten werden geladen …">
        {(saved) => {
          const list = [...waiting.filter((w) => !saved.some((x) => x.id === w.id)), ...saved]
          if (!list.length) return <Empty title="Noch keine Ernte" text="Sobald du geschleudert hast, trage hier Menge und Sorte ein. Die Jahressumme rechnet die App aus." />
          const years = new Map<string, number>()
          list.forEach((h) => years.set(h.harvested_on.slice(0, 4), (years.get(h.harvested_on.slice(0, 4)) ?? 0) + h.amount_kg))
          const best = Math.max(...years.values())
          return (
            <>
              <Card>
                <h3 className="mb-3 text-xl font-extrabold">Honigertrag pro Jahr</h3>
                <ul className="grid gap-2">
                  {[...years].map(([year, kg]) => (
                    <li key={year} className="flex items-center gap-3">
                      <span className="w-11 font-bold">{year}</span>
                      <span className="h-7 min-w-0 flex-1"><span className="block h-full rounded-md bg-honey-400" style={{ width: `${(kg / best) * 100}%` }} /></span>
                      <span className="w-20 text-right font-extrabold">{fmtKg(kg)}</span>
                    </li>
                  ))}
                </ul>
              </Card>
              <ol className="grid gap-4">
                {list.map((h) => (
                  <Entry key={h.id} date={h.harvested_on} by={h.created_by} own={mayEdit(h.created_by)} waiting={waiting.some((w) => w.id === h.id)} onEdit={() => setEdit(h)} onDelete={() => remove(h)}>
                    <p className="text-2xl font-black">{fmtKg(h.amount_kg)}</p>
                    <Facts rows={[
                      ['Sorte / Tracht', h.honey_type], ['Wassergehalt', h.water_content !== null && `${fmtNum(h.water_content, 1)} %`],
                      ['Geerntete Waben', h.harvested_combs], ['Geerntete Honigräume', h.harvested_supers],
                    ]} />
                  </Entry>
                ))}
              </ol>
            </>
          )
        }}
      </Loaded>
      {edit && <HarvestForm colonyId={colonyId} item={edit === 'new' ? null : edit} onClose={() => { setEdit(null); setStore(fresh.current); fresh.current = null }}
        onSaved={(h) => { if (h && mine) fresh.current = h; state.reload() }} />}
      {store && <HarvestToStore harvest={store} onClose={() => setStore(null)} />}
    </>
  )
}

function HarvestForm({ colonyId, item, onClose, onSaved }: { colonyId: string; item: Harvest | null; onClose: () => void; onSaved: (fresh?: HarvestInfo) => void }) {
  const { f, set } = useForm({
    date: item?.harvested_on ?? isoDay(), amount: numText(item?.amount_kg), type: item?.honey_type ?? '', water: numText(item?.water_content),
    combs: numText(item?.harvested_combs), supers: numText(item?.harvested_supers),
  })
  const draft = useRef(crypto.randomUUID())
  const save = async () => {
    const row = {
      colony_id: colonyId, harvested_on: f.date, amount_kg: requireNum(f.amount, 'Menge', { min: 0.01, max: 9999 }), honey_type: orNull(f.type),
      water_content: parseNum(f.water, 'Wassergehalt', { min: 5, max: 40 }),
      harvested_combs: parseNum(f.combs, 'Waben', { int: true }), harvested_supers: parseNum(f.supers, 'Honigräume', { int: true }),
    }
    let result: 'sent' | 'queued' = 'sent'
    if (item) await q(supabase.from('honey_harvests').update(row).eq('id', item.id))
    else result = await saveOrQueue([{ id: draft.current, kind: 'insert', table: 'honey_harvests', rows: [{ id: draft.current, ...row }], label: `Ernte vom ${fmtDate(f.date)}, ${fmtKg(row.amount_kg)}` }])
    toast(result === 'sent' ? 'Ernte gespeichert' : QUEUED)
    onSaved(item ? undefined : { kg: row.amount_kg, type: row.honey_type ?? '', water: row.water_content, date: f.date })
  }
  return (
    <FormModal title={item ? 'Ernte bearbeiten' : 'Ernte eintragen'} onSave={save} onClose={onClose}>
      <TextField label="Datum" type="date" required value={f.date} onChange={set('date')} />
      <div className="grid grid-cols-2 gap-4">
        <TextField label="Menge" decimal required suffix="kg" value={f.amount} onChange={set('amount')} />
        <TextField label="Wassergehalt" decimal suffix="%" value={f.water} onChange={set('water')} />
      </div>
      <TextField label="Honigsorte / Tracht" placeholder="z. B. Raps, Linde, Wald" value={f.type} onChange={set('type')} />
      <div className="grid grid-cols-2 gap-4">
        <TextField label="Waben" decimal value={f.combs} onChange={set('combs')} />
        <TextField label="Honigräume" decimal value={f.supers} onChange={set('supers')} />
      </div>
    </FormModal>
  )
}
