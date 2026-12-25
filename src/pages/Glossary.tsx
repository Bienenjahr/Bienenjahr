import { useRef, useState } from 'react'
import { LuArrowDown, LuArrowUp, LuCheck, LuPencil, LuPlus, LuTrash2, LuType, LuX } from 'react-icons/lu'
import { isAdminRole, useAuth, useMe } from '../lib/auth'
import { authorNames, callFunction, q, removeImages, uploadImage, useLoad } from '../lib/data'
import { fmtDate, UserError } from '../lib/format'
import { images, letter, loadEntries, openDrafts, plain } from '../lib/glossary'
import type { Block, Draft, Entry } from '../lib/glossary'
import { Link, navigate } from '../lib/router'
import { supabase } from '../lib/supabase'
import { Badge, Button, Card, Check, confirmAction, Empty, FilePick, FormModal, Loaded, Photo, SearchField, TextArea, TextField, toast, useAction } from '../components/ui'
import { Page } from '../components/Layout'

/** Beiträge prüfen die Admins im Verein der schreibenden Person, auch ohne eingeschalteten Admin-Modus. Die Datenbank zeigt Vereins-Admins nur
 *  Entwürfe, für die sie zuständig sind; Global Admins sehen alle, für Mitglieder ohne Verein und als Vertretung. */
const useReviewer = () => isAdminRole(useAuth().role)
const Status = ({ draft: d }: { draft: Draft }) => (d.status === 'pending' ? <Badge tone="grey">Wartet auf Freigabe</Badge> : <Badge tone="red">Bitte überarbeiten</Badge>)

/** Reiter „Glossar“ im Bereich Info */
export function Glossary() {
  const { me, role } = useMe()
  const reviewer = useReviewer()
  const [search, setSearch] = useState('')
  const [writing, setWriting] = useState(false)
  const state = useLoad(loadEntries, [])
  const drafts = useLoad(async () => {
    const list = await openDrafts()
    const roles = role === 'global_admin' && list.length ? await q<{ user_id: string; role: string; club_id: string | null }[]>(supabase.from('user_roles').select('user_id, role, club_id').limit(1000)) : []
    // Für Global Admins: Beiträge aus Vereinen mit eigenem Admin stehen getrennt, sie sind dessen Sache
    const clubOf = (d: Draft) => roles.find((r) => r.user_id === d.author_id)?.club_id
    const others = new Set(list.filter((d) => d.author_id !== me.id && clubOf(d) && roles.some((r) => r.role === 'admin' && r.club_id === clubOf(d))).map((d) => d.id))
    return { list, others, nameOf: reviewer ? await authorNames(list.map((d) => d.author_id)) : () => '' }
  }, [reviewer, role, me.id])
  const pending = reviewer ? drafts.data?.list.filter((d) => d.status === 'pending') ?? [] : []
  const waiting = pending.filter((d) => !drafts.data!.others.has(d.id)), elsewhere = pending.filter((d) => drafts.data!.others.has(d.id))
  const mine = drafts.data?.list.filter((d) => d.author_id === me.id && !pending.includes(d)) ?? []
  const term = search.trim().toLowerCase()
  return (
    <>
      <Button full onClick={() => setWriting(true)}><LuPlus className="size-5" /> Beitrag schreiben</Button>
      {waiting.length > 0 && <DraftList title={`Zu prüfen (${waiting.length})`} list={waiting} nameOf={drafts.data!.nameOf} />}
      {elsewhere.length > 0 && <DraftList title={`Warten auf den Vereins-Admin (${elsewhere.length})`} list={elsewhere} nameOf={drafts.data!.nameOf} />}
      {mine.length > 0 && <DraftList title="Deine Beiträge in Arbeit" list={mine} />}
      <SearchField label="Glossar durchsuchen" value={search} onChange={setSearch} />
      <Loaded state={state} text="Glossar wird geladen …">
        {(all) => {
          const list = all.filter((e) => `${e.title} ${plain(e.blocks)}`.toLowerCase().includes(term))
            .sort((a, b) => Number(b.title.toLowerCase().includes(term)) - Number(a.title.toLowerCase().includes(term)) || a.title.localeCompare(b.title, 'de'))
          if (!list.length) return all.length ? <Empty title="Nichts gefunden" text={`Zu „${search.trim()}“ gibt es noch keinen Beitrag. Schreib den ersten.`} /> : <Empty title="Das Glossar ist noch leer" text="Erkläre einen Begriff aus der Imkerei, mit Text und Bildern. Nach der Freigabe können ihn alle in der App lesen." />
          const groups = new Map<string, Entry[]>()
          list.forEach((e) => { const k = term ? '' : letter(e.title); groups.set(k, [...(groups.get(k) ?? []), e]) })
          return [...groups].map(([k, entries]) => (
            <section key={k} className="grid gap-2">
              {k && <h2 className="text-2xl font-black text-honey-700">{k}</h2>}
              {entries.map((e) => {
                const [cover] = images(e.blocks), text = plain(e.blocks)
                return (
                  <Link key={e.id} to={`/hilfe/glossar/${e.id}`} className="flex min-w-0 items-center gap-3 rounded-2xl bg-white p-3 ring-1 ring-honey-200 hover:ring-2 hover:ring-honey-500">
                    <span className="min-w-0 flex-1"><b className="block text-lg font-extrabold leading-snug [overflow-wrap:anywhere]">{e.title}</b>{text && <span className="line-clamp-2 text-ink-soft [overflow-wrap:anywhere]">{text}</span>}</span>
                    {cover && <Photo bucket="glossary" path={cover} alt="" className="size-16 shrink-0 rounded-xl" />}
                  </Link>
                )
              })}
            </section>
          ))
        }}
      </Loaded>
      {writing && <EntryForm entries={state.data ?? []} onClose={() => setWriting(false)} onSaved={drafts.reload} />}
    </>
  )
}

const DraftList = ({ title, list, nameOf }: { title: string; list: Draft[]; nameOf?: (id: string | null) => string }) => (
  <section className="grid gap-2">
    <h2 className="text-xl font-extrabold">{title}</h2>
    <Card className="bg-honey-100! py-1!">
      <ul>
        {list.map((d) => (
          <li key={d.id} className="border-b border-honey-300 last:border-0">
            <Link to={`/hilfe/entwurf/${d.id}`} className="grid min-h-14 gap-1 py-3">
              <b className="text-lg font-extrabold leading-snug underline decoration-honey-500 decoration-2 underline-offset-4 [overflow-wrap:anywhere]">{d.title}</b>
              <span className="flex flex-wrap items-center gap-2 text-sm text-ink-soft">{nameOf ? <>{nameOf(d.author_id)}, {fmtDate(d.updated_at)}</> : <Status draft={d} />}{d.entry_id && <Badge>Änderung</Badge>}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  </section>
)

function Blocks({ blocks, title }: { blocks: Block[]; title: string }) {
  return (
    <div className="grid max-w-prose gap-4">
      {blocks.map((b, i) => (b.type === 'text' ? <p key={i} className="whitespace-pre-line [overflow-wrap:anywhere]">{b.text}</p> : (
        <figure key={i}>
          <Photo bucket="glossary" path={b.path} alt={b.caption || `Bild zu ${title}`} className="min-h-40 w-full rounded-xl" />
          {b.caption && <figcaption className="mt-1 text-sm text-ink-soft [overflow-wrap:anywhere]">{b.caption}</figcaption>}
        </figure>
      )))}
    </div>
  )
}

/** Veröffentlichter Beitrag */
export function GlossaryEntry({ id }: { id: string }) {
  const { me, role } = useMe()
  const [editing, setEditing] = useState<{ draft?: Draft } | null>(null)
  const { busy, run } = useAction()
  const state = useLoad(async () => {
    const entries = await loadEntries(), entry = entries.find((e) => e.id === id)
    if (!entry) throw new UserError('Diesen Beitrag gibt es nicht mehr.')
    const nameOf = await authorNames([entry.author_id, entry.editor_id]).catch(() => () => '')
    return { entries, entry, nameOf }
  }, [id])
  // Hat die Person schon eine offene Änderung, arbeitet sie daran weiter
  const edit = () => run(async () => setEditing({ draft: (await openDrafts()).find((d) => d.entry_id === id && d.author_id === me.id) }))
  const remove = async (e: Entry) => {
    if (!(await confirmAction('Beitrag löschen?', `„${e.title}“ verschwindet für alle aus dem Glossar.`))) return
    if (await run(() => q(supabase.from('glossary_entries').delete().eq('id', e.id)))) { removeImages('glossary', images(e.blocks)); toast('Beitrag gelöscht'); navigate('/hilfe/glossar', true) }
  }
  return (
    <Page title={state.data?.entry.title ?? 'Glossar'} back={{ to: '/hilfe/glossar', label: 'Glossar' }}>
      <Loaded state={state} text="Beitrag wird geladen …">
        {({ entries, entry: e, nameOf }) => (
          <>
            <Card>
              <Blocks blocks={e.blocks} title={e.title} />
              <p className="mt-4 text-sm text-ink-soft">{nameOf(e.author_id) && `Von ${nameOf(e.author_id)}${e.editor_id ? `, ergänzt von ${nameOf(e.editor_id)}` : ''}. `}Stand: {fmtDate(e.updated_at)}</p>
            </Card>
            <Button variant="soft" full busy={busy} onClick={edit}><LuPencil className="size-5" /> Ergänzen oder verbessern</Button>
            {(role === 'global_admin' || e.author_id === me.id) && <Button variant="ghost" full disabled={busy} onClick={() => remove(e)}><LuTrash2 className="size-5" /> Beitrag löschen</Button>}
            {editing && <EntryForm entry={e} draft={editing.draft} entries={entries} onClose={() => setEditing(null)} onSaved={(d) => navigate(`/hilfe/entwurf/${d.id}`)} />}
          </>
        )}
      </Loaded>
    </Page>
  )
}

/** Eingereichte Fassung: für die Person selbst und für die Admins, die sie freigeben */
export function GlossaryDraft({ id }: { id: string }) {
  const { me, club } = useMe()
  const reviewer = useReviewer()
  const [dialog, setDialog] = useState<'edit' | 'reject' | null>(null)
  const { busy, run } = useAction()
  const state = useLoad(async () => {
    const draft = await q<Draft | null>(supabase.from('glossary_drafts').select('*').eq('id', id).maybeSingle())
    if (!draft) throw new UserError('Diesen Entwurf gibt es nicht mehr.')
    const [entries, nameOf] = await Promise.all([loadEntries(), authorNames([draft.author_id])])
    return { draft, entries, entry: entries.find((e) => e.id === draft.entry_id), nameOf }
  }, [id])
  const back = () => navigate('/hilfe/glossar', true)
  const approve = (d: Draft, old?: Entry) => run(async () => {
    const entry = await q<string>(supabase.rpc('approve_glossary', { _id: d.id, _seen: d.updated_at }))
    toast('Beitrag veröffentlicht')
    callFunction('notify', { type: 'glossary_decided', id: d.id }).catch(() => undefined)
    if (old) removeImages('glossary', images(old.blocks).filter((p) => !images(d.blocks).includes(p)))
    navigate(`/hilfe/glossar/${entry}`, true)
  })
  const withdraw = async (d: Draft, old?: Entry) => {
    if (!(await confirmAction('Beitrag zurückziehen?', `„${d.title}“ wird nicht veröffentlicht und geht verloren.`, 'Zurückziehen'))) return
    if (await run(() => q(supabase.from('glossary_drafts').delete().eq('id', d.id)))) { removeImages('glossary', images(d.blocks).filter((p) => !old || !images(old.blocks).includes(p))); toast('Zurückgezogen'); back() }
  }
  return (
    <Page title={state.data?.draft.title ?? 'Entwurf'} back={{ to: '/hilfe/glossar', label: 'Glossar' }}>
      <Loaded state={state} text="Entwurf wird geladen …">
        {({ draft: d, entries, entry, nameOf }) => {
          const own = d.author_id === me.id, open = d.status !== 'approved'
          return (
            <>
              {open ? (
                <div className="rounded-2xl bg-honey-100 p-4">
                  <Status draft={d} />
                  {d.status === 'pending' && <p className="mt-2">{own && !reviewer ? `${club ? 'Ein Admin deines Vereins' : 'Ein Global Admin'} prüft deinen Beitrag. Danach können ihn alle in der App lesen.` : `Eingereicht von ${nameOf(d.author_id)} am ${fmtDate(d.updated_at)}. Text und Bilder sind laut Angabe eigene oder erlaubt.`}</p>}
                  {d.status === 'rejected' && <p className="mt-2 whitespace-pre-line [overflow-wrap:anywhere]">{d.review_note || 'Der Beitrag wurde so noch nicht freigegeben.'}</p>}
                  {d.entry_id && <p className="mt-2">Das ist eine Änderung. <Link to={`/hilfe/glossar/${d.entry_id}`} className="font-bold underline decoration-honey-500 underline-offset-4">Bisherige Fassung ansehen</Link></p>}
                  {reviewer && entry && d.base_at && d.base_at !== entry.updated_at && <p className="mt-2 font-bold text-alarm">Achtung: Der Beitrag wurde inzwischen von jemand anderem geändert. Gibst du diese Fassung frei, ersetzt sie die andere.</p>}
                </div>
              ) : <div className="rounded-2xl bg-leaf-soft p-4 text-leaf"><b>Freigegeben.</b> <Link to={`/hilfe/glossar/${d.entry_id}`} className="font-bold underline underline-offset-4">Zum Beitrag</Link></div>}
              <Card><h2 className="mb-3 text-2xl font-extrabold [overflow-wrap:anywhere]">{d.title}</h2><Blocks blocks={d.blocks} title={d.title} /></Card>
              {open && (
                <div className="grid gap-2">
                  {reviewer && d.status === 'pending' && <Button full busy={busy} onClick={() => approve(d, entry)}><LuCheck className="size-5" /> Freigeben und veröffentlichen</Button>}
                  <Button variant="soft" full disabled={busy} onClick={() => setDialog('edit')}><LuPencil className="size-5" /> Bearbeiten</Button>
                  {reviewer && d.status === 'pending' && !own && <Button variant="soft" full disabled={busy} onClick={() => setDialog('reject')}><LuX className="size-5" /> Zur Überarbeitung zurückgeben</Button>}
                  <Button variant="ghost" full disabled={busy} onClick={() => withdraw(d, entry)}><LuTrash2 className="size-5" /> {own ? 'Zurückziehen' : 'Löschen'}</Button>
                </div>
              )}
              {dialog === 'edit' && <EntryForm draft={d} entry={entry} entries={entries} onClose={() => setDialog(null)} onSaved={state.reload} />}
              {dialog === 'reject' && <RejectForm draft={d} onClose={() => setDialog(null)} onSaved={back} />}
            </>
          )
        }}
      </Loaded>
    </Page>
  )
}

function RejectForm({ draft, onClose, onSaved }: { draft: Draft; onClose: () => void; onSaved: () => void }) {
  const [note, setNote] = useState('')
  return (
    <FormModal title="Zurückgeben" submit="Zurückgeben" onClose={onClose} onSave={async () => {
      await q(supabase.rpc('reject_glossary', { _id: draft.id, _note: note }))
      toast('Beitrag zurückgegeben')
      callFunction('notify', { type: 'glossary_decided', id: draft.id }).catch(() => undefined)
      onSaved()
    }}>
      <TextArea label="Was soll geändert werden?" required rows={4} maxLength={1000} hint="Das liest die Person, die den Beitrag geschrieben hat." value={note} onChange={setNote} />
    </FormModal>
  )
}

type Part = Block & { key: string }
const part = (b: Block): Part => ({ ...b, key: crypto.randomUUID() })

/** Beitrag aus beliebig vielen Texten und Bildern zusammenstellen und zur Prüfung einreichen */
function EntryForm({ entry, draft, entries, onClose, onSaved }: { entry?: Entry; draft?: Draft; entries: Entry[]; onClose: () => void; onSaved: (d: Draft) => void }) {
  const { me } = useMe()
  const from = draft ?? entry, foreign = Boolean(draft && draft.author_id !== me.id)
  const [title, setTitle] = useState(from?.title ?? '')
  const [parts, setParts] = useState<Part[]>(() => (from?.blocks ?? [{ type: 'text', text: '' } as Block]).map(part))
  const [mine, setMine] = useState(foreign)
  const { busy, run } = useAction()
  const added = useRef<string[]>([]), saved = useRef(false), touched = useRef(false), draftId = useRef(crypto.randomUUID())
  const change = (next: Part[]) => { touched.current = true; setParts(next) }
  const edit = (key: string, values: Partial<{ text: string; caption: string }>) => change(parts.map((p) => (p.key === key ? { ...p, ...values } as Part : p)))
  const move = (i: number, by: number) => { const next = [...parts]; [next[i], next[i + by]] = [next[i + by], next[i]]; change(next) }
  const addImages = (files: File[]) => run(async () => {
    const fresh: Part[] = []
    for (const file of files.slice(0, 40 - parts.length)) { const path = await uploadImage('glossary', me.id, file); added.current.push(path); fresh.push(part({ type: 'bild', path, caption: '' })) }
    touched.current = true
    setParts((old) => [...old, ...fresh])
  })
  const save = async () => {
    if (busy) throw new UserError('Einen Moment, die Bilder werden noch hochgeladen.')
    const name = title.trim(), same = entries.find((e) => e.id !== entry?.id && e.title.trim().toLowerCase() === name.toLowerCase())
    if (same) throw new UserError(`„${same.title}“ gibt es schon im Glossar. Öffne den Beitrag und ergänze ihn.`)
    const blocks = parts.flatMap(({ key: _, ...b }): Block[] => (b.type === 'text' ? (b.text.trim() ? [{ ...b, text: b.text.trim() }] : []) : [{ ...b, caption: b.caption.trim() }]))
    if (!blocks.length) throw new UserError('Schreib etwas oder füge ein Bild ein.')
    if (!mine) throw new UserError('Bitte bestätige, dass du Text und Bilder verwenden darfst.')
    const row = { title: name, blocks }
    const result = await q<Draft>(draft ? supabase.from('glossary_drafts').update(row).eq('id', draft.id).select().single()
      : supabase.from('glossary_drafts').insert({ id: draftId.current, ...row, entry_id: entry?.id ?? null, own_work: true }).select().single())
    saved.current = true
    const used = images(blocks), kept = entry ? images(entry.blocks) : []
    removeImages('glossary', [...(draft ? images(draft.blocks) : []), ...added.current].filter((p) => !used.includes(p) && !kept.includes(p)))
    if (!foreign) callFunction('notify', { type: 'glossary_draft', id: result.id }).catch(() => undefined)
    toast(foreign ? 'Gespeichert' : 'Eingereicht. Nach der Prüfung erscheint der Beitrag für alle.')
    onSaved(result)
  }
  const close = async () => {
    if (!saved.current && touched.current && !(await confirmAction('Eingaben verwerfen?', 'Was du geschrieben hast, ist noch nicht gespeichert.', 'Verwerfen'))) return
    if (!saved.current) removeImages('glossary', added.current)
    onClose()
  }
  return (
    <FormModal title={from ? 'Beitrag bearbeiten' : 'Beitrag schreiben'} submit={foreign ? 'Speichern' : 'Zur Prüfung einreichen'} onSave={save} onClose={close}>
      <TextField label="Thema oder Begriff" required maxLength={120} placeholder="z. B. Weiselzelle" value={title} onChange={(v) => { touched.current = true; setTitle(v) }} />
      {parts.map((p, i) => (
        <section key={p.key} aria-label={p.type === 'text' ? `Text ${i + 1}` : `Bild ${i + 1}`} className="grid min-w-0 gap-2 rounded-2xl bg-white p-3 ring-1 ring-honey-200">
          {p.type === 'text' ? <TextArea label="Text" rows={5} maxLength={5000} value={p.text} onChange={(text) => edit(p.key, { text })} />
            : <><Photo bucket="glossary" path={p.path} alt="Ausgewähltes Bild" className="max-h-72 min-h-32 w-full rounded-xl" /><TextField label="Bildunterschrift" maxLength={300} value={p.caption} onChange={(caption) => edit(p.key, { caption })} /></>}
          {parts.length > 1 && (
            <div className="flex justify-end gap-1">
              <Button variant="ghost" className="px-0!" label="Nach oben" disabled={i === 0} onClick={() => move(i, -1)}><LuArrowUp className="size-5" /></Button>
              <Button variant="ghost" className="px-0!" label="Nach unten" disabled={i === parts.length - 1} onClick={() => move(i, 1)}><LuArrowDown className="size-5" /></Button>
              <Button variant="ghost" className="px-0!" label="Entfernen" onClick={() => change(parts.filter((x) => x.key !== p.key))}><LuTrash2 className="size-5" /></Button>
            </div>
          )}
        </section>
      ))}
      {parts.length < 40 && (
        <div className="flex flex-wrap gap-2">
          <Button variant="soft" className="flex-1" onClick={() => change([...parts, part({ type: 'text', text: '' })])}><LuType className="size-5" /> Text</Button>
          <div className="flex-1 [&>label]:w-full"><FilePick label="Bilder" multiple busy={busy} onFiles={addImages} /></div>
        </div>
      )}
      {!foreign && <Check label="Text und Bilder sind von mir, oder ich darf sie hier veröffentlichen. Erkennbare Personen sind einverstanden." checked={mine} onChange={setMine} />}
      {!foreign && <p className="text-sm text-ink-soft">Bitte nichts aus Büchern oder dem Internet kopieren. Dein Name steht beim Beitrag.</p>}
    </FormModal>
  )
}
