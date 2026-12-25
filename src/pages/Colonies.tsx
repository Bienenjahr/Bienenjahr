import { useState } from 'react'
import { LuBookOpenCheck, LuCombine, LuDroplets, LuFileText, LuListChecks, LuMapPin, LuPlus } from 'react-icons/lu'
import { useMe } from '../lib/auth'
import { escapeDays, escapeLate, loadApiaries, loadColonies, loadColoniesOf, loadSitesOf, sortColonies } from '../lib/colonies'
import { useOnSynced, useSync, withPending } from '../lib/offline'
import { q, useLoad } from '../lib/data'
import { ago, fmtDate, isoDay, numText, parseNum, requireNum } from '../lib/format'
import { Link, navigate } from '../lib/router'
import { shareName, useShares, viewing } from '../lib/shares'
import { supabase } from '../lib/supabase'
import { FORMATION, INSERT_COLOR, INSERT_TONE, INSERTS, REASONS } from '../lib/types'
import { judge, loadCardMites } from '../lib/varroa'
import type { MitePoint } from '../lib/varroa'
import type { Colony, Insert } from '../lib/types'
import { Badge, Button, cx, Empty, FormModal, Loaded, SearchField, Select, Tabs, TextField, toast, useForm } from '../components/ui'
import { ColonyUsage } from './Pay'
import { ApiaryManager } from './Apiaries'
import { MergeDialog } from './Merge'
import { groupByApiary } from './QuickEntry'
import { PdfExport } from './PdfExport'
import { Page } from '../components/Layout'
import { useColonyView, ViewMenu } from '../components/ViewMenu'
import { MiteSpark } from '../components/MiteSpark'
import { colonyKind, Hive, QueenYear } from '../components/Hive'
import { Toggle } from '../components/Toggle'

/** Was im Volk liegt. Eine vergessene Bienenflucht wird rot und zeigt, seit wann sie liegt. */
export function InsertBadges({ colony: c }: { colony: Colony }) {
  const days = escapeDays(c)
  return (Object.keys(INSERTS) as Insert[]).filter((k) => c[k]).map((k) => (k === 'bee_escape' && escapeLate(c)
    ? <Badge key={k} tone="alarm">{INSERTS[k]} seit {days} Tagen</Badge> : <Badge key={k} tone={INSERT_TONE[k]}>{INSERTS[k]}</Badge>))
}

export function ColonyStatus({ colony: c }: { colony: Colony }) {
  if (c.status === 'archived') return <Badge tone="grey">Archiviert: {REASONS[c.archive_reason ?? ''] ?? 'ohne Grund'}</Badge>
  return (
    <>
      <Badge tone="active">Aktiv</Badge>
      <InsertBadges colony={c} />
    </>
  )
}

export function ColonyCard({ colony: c, mites }: { colony: Colony; mites?: MitePoint[] }) {
  const kind = colonyKind(c)
  return (
    <Link to={`/voelker/${c.id}`} className={cx('flex min-w-0 flex-col overflow-hidden rounded-2xl ring-2 hover:ring-4', kind.tile)}>
      <div className={cx('flex flex-wrap items-baseline justify-between gap-x-3 px-4 py-2', kind.band)}>
        <h3 className="min-w-0 text-xl font-extrabold [overflow-wrap:anywhere]">{c.name}</h3>
        <span className="font-bold">{kind.label}</span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col justify-between p-4">
      <div className="flex min-w-0 items-end gap-3">
      <Hive colony={c} className="w-16 shrink-0" />
      <div className="min-w-0 flex-1 self-start">
        <div className="mb-1.5 flex flex-wrap gap-1.5"><ColonyStatus colony={c} /></div>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 text-[0.95rem] sm:gap-x-2 [&_dt]:text-ink-soft">
          <dt>Zargen</dt><dd className="font-bold">{c.boxes}</dd>
          <dt>Honigräume</dt><dd className="font-bold">{c.honey_supers}</dd>
          <dt>Königin</dt><dd className="font-bold"><QueenYear year={c.queen_year} /></dd>
          <dt>Durchsicht</dt><dd className="font-bold">{c.last_inspection_on ? fmtDate(c.last_inspection_on) : 'noch keine'}</dd>
        </dl>
      </div>
      </div>
      {mites && <div className="mt-3 border-t border-honey-200 pt-3"><MiteSpark points={mites} colony={c} /></div>}
      </div>
    </Link>
  )
}

/** Eine Zeile je Volk: Name, das Wichtigste in Kürze und alles, was Aufmerksamkeit braucht */
function ColonyRow({ colony: c, mites }: { colony: Colony; mites?: MitePoint[] }) {
  const kind = colonyKind(c), last = mites?.[mites.length - 1], verdict = last ? judge(last, c) : null
  return (
    <Link to={`/voelker/${c.id}`} className={cx('flex min-h-14 min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl px-3 py-1.5 ring-2 ring-inset hover:ring-ink', kind.tile)}>
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        <span className="block font-extrabold leading-tight">{c.name}</span>
        <span className="block text-sm text-ink-soft">{kind.label}, {c.boxes} {c.boxes === 1 ? 'Zarge' : 'Zargen'}{c.honey_supers > 0 && `, ${c.honey_supers} ${c.honey_supers === 1 ? 'Honigraum' : 'Honigräume'}`}</span>
      </span>
      {c.status === 'active' && <span className="shrink-0 text-right text-sm leading-tight"><span className="block text-ink-soft">Durchsicht</span><b>{c.last_inspection_on ? ago(c.last_inspection_on) : 'noch keine'}</b></span>}
      <span className="flex w-full flex-wrap gap-1 empty:hidden">
        <InsertBadges colony={c} />
        {verdict && verdict.tone !== 'green' && <Badge tone={verdict.tone === 'red' ? 'alarm' : 'hive'}>Varroa {verdict.label.toLowerCase()}</Badge>}
      </span>
    </Link>
  )
}

export function Colonies() {
  const { me, limit } = useMe()
  const [filter, setFilter] = useState<'active' | 'archived'>('active')
  const [search, setSearch] = useState('')
  const [pdf, setPdf] = useState<Colony[] | null>(null)
  const [form, setForm] = useState<'colony' | 'split' | null>(null)
  // Global Admins dürfen alle Völker lesen, hier sollen aber nur die eigenen stehen.
  const shares = useShares()
  const helping = shares.data?.filter((s) => s.direction === 'in' && s.accepted) ?? []
  const [picked, setPicked] = useState(viewing.current)
  const other = helping.find((s) => s.user_id === picked)
  // Bis die Verbindungen geladen sind, gilt die letzte Auswahl; eine beendete Verbindung führt zurück zu den eigenen Völkern.
  const owner = other || (picked && !shares.data && !shares.error) ? picked! : me.id
  const own = owner === me.id
  const show = (id: string) => { viewing.current = id === me.id ? null : id; setPicked(viewing.current) }
  const loaded = useLoad(() => (own ? loadColonies(me.id) : loadColoniesOf(owner)), [me.id, owner])
  const { ops } = useSync()
  const state = { ...loaded, data: loaded.data && withPending(loaded.data, ops) }
  const [view, setView] = useColonyView()
  const sites = useLoad(async () => (own ? loadApiaries(me.id) : loadSitesOf(owner)), [me.id, owner])
  const ids = state.data?.map((c) => c.id) ?? []
  const mites = useLoad(() => loadCardMites(owner, ids), [owner, ids.join()])
  const [managing, setManaging] = useState(false)
  const [merging, setMerging] = useState(false)
  useOnSynced(state.reload)
  const active = state.data?.filter((c) => c.status === 'active').length ?? 0
  // Bei erreichtem Limit direkt zur Erklärung statt erst nach dem Ausfüllen eine Absage
  const open = (kind: 'colony' | 'split') => (limit !== null && active >= limit ? navigate('/test') : setForm(kind))
  return (
    <Page title="Völker" action={own &&
      <div className="flex gap-2">
        <Button onClick={() => open('colony')}><LuPlus className="size-5" /> Volk</Button>
        <Button onClick={() => open('split')}><LuPlus className="size-5" /> Ableger</Button>
      </div>
    }>
      {helping.length > 0 && <Select label="Völker von" options={{ [me.id]: 'Mir', ...Object.fromEntries(helping.map((s) => [s.user_id!, shareName(s)])) }} value={owner} onChange={show} />}
      {own && state.data && <ColonyUsage active={active} />}
      <div className={cx('grid gap-3', own && 'grid-cols-2')}>
        <Button className="px-2!" onClick={() => navigate('/voelker/schnelleingabe')}><LuListChecks className="size-5" /> Schnelleingabe</Button>
        {own && <Button variant="soft" className="px-2!" disabled={!sites.data} onClick={() => setManaging(true)}><LuMapPin className="size-5" /> Standorte</Button>}
      </div>
      {own && (
        <div className="grid grid-cols-2 gap-3">
          <Button variant="soft" className="px-2!" onClick={() => navigate('/voelker/bestandsbuch')}><LuBookOpenCheck className="size-5" /> Bestandsbuch</Button>
          <Button variant="soft" className="px-2!" onClick={() => navigate('/voelker/honig')}><LuDroplets className="size-5" /> Honig</Button>
          {active > 1 && <Button variant="soft" className="col-span-2 px-2!" onClick={() => setMerging(true)}><LuCombine className="size-5" /> Völker vereinigen</Button>}
        </div>
      )}
      <div className="flex gap-3">
        <div className="min-w-0 flex-1"><SearchField label="Volk suchen" value={search} onChange={setSearch} /></div>
        <ViewMenu view={view} onChange={setView} />
      </div>
      <Tabs label="Status" tabs={{ active: 'Aktiv', archived: 'Archiviert' }} value={filter} onChange={setFilter} />
      <Loaded state={state} text="Deine Völker werden geladen …">
        {(all) => {
          const list = sortColonies(all.filter((c) => c.status === filter && c.name.toLowerCase().includes(search.trim().toLowerCase())))
          if (list.length) {
            return (
              <>
                {groupByApiary(list, sites.data ?? []).map((g, _, all) => (
                  <section key={g.id} className="grid gap-3">
                    {(all.length > 1 || g.id) && <h2 className="flex items-center gap-2 text-xl font-extrabold"><LuMapPin className="size-5 shrink-0 text-honey-500" aria-hidden /> {g.name} ({g.list.length})</h2>}
                    {view.compact ? <div className="grid gap-2 md:grid-cols-2">{g.list.map((c) => <ColonyRow key={c.id} colony={c} mites={c.status === 'active' ? mites.data?.[c.id] : undefined} />)}</div>
                      : <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,18.5rem),1fr))] gap-3">{g.list.map((c) => <ColonyCard key={c.id} colony={c} mites={c.status === 'active' ? mites.data?.[c.id] : undefined} />)}</div>}
                  </section>
                ))}
                <Button variant="soft" full onClick={() => setPdf(list)}><LuFileText className="size-5" /> {list.length === 1 ? 'Stockkarte' : `${list.length} Stockkarten`} als PDF</Button>
              </>
            )
          }
          if (search.trim()) return <Empty title="Nichts gefunden" text={`Kein Volk passt zu „${search.trim()}“.`} />
          if (filter === 'archived') return <Empty title="Das Archiv ist leer" text="Aufgelöste oder verlorene Völker findest du später hier, samt Stockkarte." />
          return (
            <Empty title="Noch summt hier nichts" text={own ? 'Lege dein erstes Volk an. Danach kannst du Durchsichten und Ernten eintragen.' : 'Hier ist noch kein Volk angelegt.'}>
              {own && <Button onClick={() => open('colony')}>Erstes Volk anlegen</Button>}
            </Empty>
          )
        }}
      </Loaded>
      {managing && sites.data && <ApiaryManager apiaries={sites.data} colonies={state.data ?? []} onClose={() => setManaging(false)} onChanged={() => { sites.reload(); state.reload() }} />}
      {merging && state.data && <MergeDialog colonies={state.data} onClose={() => setMerging(false)} onMerged={(id) => navigate(`/voelker/${id}`)} />}
      {pdf && <PdfExport colonies={pdf} family={state.data ?? []} owner={other && shareName(other)} onClose={() => setPdf(null)} />}
      {form && (
        <ColonyForm split={form === 'split'} parents={state.data?.filter((c) => c.status === 'active') ?? []}
          onClose={() => setForm(null)} onSaved={(id) => navigate(`/voelker/${id}`)} />
      )}
    </Page>
  )
}

const NEW_SITE = 'neu'

export function ColonyForm({ colony, split, parents, onClose, onSaved }: {
  colony?: Colony; split: boolean; parents: Colony[]; onClose: () => void; onSaved: (id: string) => void
}) {
  const { me } = useMe()
  // Standorte sind privat. Bearbeitet jemand anderes das Volk, bleibt dessen Standort unberührt und unsichtbar.
  const own = !colony || colony.owner_id === me.id
  const sites = useLoad(async () => (own ? loadApiaries(me.id) : []), [own, me.id])
  const year = new Date().getFullYear()
  const [asSplit, setAsSplit] = useState(split)
  const { f, set } = useForm({
    name: colony?.name ?? '', boxes: numText(colony?.boxes ?? 1), supers: numText(colony?.honey_supers ?? 0),
    queen: colony ? numText(colony.queen_year) : split ? String(year) : '',
    parent: colony?.parent_colony_id ?? '', formation: colony?.formation_type ?? '', site: colony?.apiary_id ?? '', newSite: '',
    queen_excluder: colony?.queen_excluder ?? false, bee_escape: colony?.bee_escape ?? false,
    excluderSince: colony?.queen_excluder_since ?? '', escapeSince: colony?.bee_escape_since ?? '',
  })
  const save = async () => {
    const row: Record<string, unknown> = {
      name: f.name.trim(), ...(own ? { apiary_id: f.site && f.site !== NEW_SITE ? f.site : null } : {}),
      boxes: requireNum(f.boxes, 'Zargen', { max: 20, int: true }),
      honey_supers: requireNum(f.supers || '0', 'Honigräume', { max: 20, int: true }),
      queen_excluder: f.queen_excluder, bee_escape: f.bee_escape,
      ...(f.queen_excluder ? { queen_excluder_since: f.excluderSince || isoDay() } : {}), ...(f.bee_escape ? { bee_escape_since: f.escapeSince || isoDay() } : {}),
      queen_year: parseNum(f.queen, 'Königinnenjahr', { min: 2000, max: year, int: true }),
      is_split: asSplit,
      // Wird aus einem Ableger ein Wirtschaftsvolk, bleibt seine Herkunft erhalten
      parent_colony_id: asSplit ? f.parent || null : colony?.parent_colony_id ?? null,
      formation_type: asSplit ? f.formation || null : colony?.formation_type ?? null,
    }
    if (own && f.site === NEW_SITE) {
      const site = await q<{ id: string }>(supabase.from('apiaries').insert({ name: f.newSite.trim() }).select('id').single())
      row.apiary_id = site.id
      set('site')(site.id) // damit ein zweiter Versuch den Standort nicht noch einmal anlegt
      await sites.reload()
    }
    const saved = await q<Colony>(colony
      ? supabase.from('colonies').update(row).eq('id', colony.id).select().single()
      : supabase.from('colonies').insert(row).select().single())
    toast(colony ? 'Volk gespeichert' : split ? 'Ableger angelegt' : 'Volk angelegt')
    onSaved(saved.id)
  }
  const kind = split && !colony ? 'Ableger' : 'Volk'
  const options = Object.fromEntries(parents.filter((p) => p.id !== colony?.id).map((p) => [p.id, p.name]))
  return (
    <FormModal title={colony ? `${kind} bearbeiten` : `${kind} anlegen`} onSave={save} onClose={onClose}>
      <TextField label="Name" required maxLength={100} placeholder="z. B. Volk 7 am Waldrand" value={f.name} onChange={set('name')} />
      {own && <Select label="Standort" options={{ ...Object.fromEntries((sites.data ?? []).map((s) => [s.id, s.name])), [NEW_SITE]: 'Neuer Standort …' }} empty="Kein Standort" value={f.site} onChange={set('site')} />}
      {own && f.site === NEW_SITE && <TextField label="Name des Standorts" required maxLength={100} value={f.newSite} onChange={set('newSite')} />}
      {colony && (
        <div>
          <p className="mb-1 font-bold">Art</p>
          <div className="flex gap-2 [&>button:last-child]:flex-[1.6]" role="group" aria-label="Art">
            <Toggle color="bg-leaf text-white" on={asSplit} onClick={() => setAsSplit(true)}>Ableger</Toggle>
            <Toggle color="bg-honey-400 text-ink" on={!asSplit} onClick={() => setAsSplit(false)}>Wirtschaftsvolk</Toggle>
          </div>
        </div>
      )}
      <div className="grid grid-cols-2 gap-4">
        <TextField label="Zargen" decimal value={f.boxes} onChange={set('boxes')} />
        {(!split || colony) && <TextField label="Honigräume" decimal value={f.supers} onChange={set('supers')} />}
      </div>
      <div>
        <p className="mb-1 font-bold">Im Volk eingelegt</p>
        <div className="flex flex-wrap gap-2 [&>button]:min-w-[9.2rem]" role="group" aria-label="Im Volk eingelegt">
          <Toggle color={INSERT_COLOR.queen_excluder} on={f.queen_excluder} onClick={() => set('queen_excluder')(!f.queen_excluder)}>{INSERTS.queen_excluder}</Toggle>
          <Toggle color={INSERT_COLOR.bee_escape} on={f.bee_escape} onClick={() => set('bee_escape')(!f.bee_escape)}>{INSERTS.bee_escape}</Toggle>
        </div>
      </div>
      {(f.queen_excluder || f.bee_escape) && (
        <div className="grid gap-4 sm:grid-cols-2">
          {f.queen_excluder && <TextField label="Absperrgitter seit" type="date" value={f.excluderSince || isoDay()} onChange={set('excluderSince')} />}
          {f.bee_escape && <TextField label="Bienenflucht seit" type="date" value={f.escapeSince || isoDay()} onChange={set('escapeSince')} />}
        </div>
      )}
      <TextField label="Königinnenjahr" decimal hint="Leer lassen, wenn unbekannt." value={f.queen} onChange={set('queen')} />
      {asSplit && (
        <>
          <Select label="Art der Bildung" options={FORMATION} empty="Keine Angabe" value={f.formation} onChange={set('formation')} />
          <Select label="Muttervolk" options={options} empty="Ohne Muttervolk" value={f.parent} onChange={set('parent')} />
        </>
      )}
    </FormModal>
  )
}
