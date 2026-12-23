import { useState } from 'react'
import { LuCheck, LuChevronLeft, LuChevronRight, LuMail, LuMapPin, LuPencil, LuPhone, LuPlus, LuTrash2, LuX } from 'react-icons/lu'
import { useMe } from '../lib/auth'
import { q, removeImages, uploadImage, useLoad } from '../lib/data'
import { fmtDate, fmtDateTime, isoDay, orNull, requireNum, toLocalInput, numText, UserError } from '../lib/format'
import type { ClubTab } from '../lib/clubTab'
import { clubTab } from '../lib/clubTab'
import { Link } from '../lib/router'
import { supabase } from '../lib/supabase'
import type { ClubEvent, Contact, FeedOrder, FeedProduct, Rsvp } from '../lib/types'
import { Avatar, Badge, Button, Card, Check, confirmAction, cx, Empty, FilePick, FormModal, Loaded, Modal, Tabs, TextArea, TextField, toast, useAction, useForm } from '../components/ui'
import { ClubSwitch } from '../components/ClubSwitch'
import { Page } from '../components/Layout'
import { Swarms } from './Swarms'
import { Links } from './Links'
import { notifyMembers } from '../lib/notify'


export function Club({ start }: { start?: ClubTab }) {
  const { club } = useMe()
  const [tab, setTab] = useState(start ?? clubTab.current)
  return (
    <Page title={club!.name}>
      <ClubSwitch />
      <Tabs label="Bereich" tabs={{ termine: 'Termine', schwarm: 'Schwarm', bestellungen: 'Sammelbestellung', kontakte: 'Kontakte', links: 'Links' }} value={tab} onChange={(t) => { clubTab.current = t; setTab(t) }} />
      {tab === 'termine' && <Events />}
      {tab === 'schwarm' && <Swarms />}
      {tab === 'bestellungen' && <Orders />}
      {tab === 'kontakte' && <Contacts />}
      {tab === 'links' && <Links />}
    </Page>
  )
}

// ------------------------------------------------------------ Termine
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember']

function Events() {
  const { me, isAdmin, club } = useMe()
  const [view, setView] = useState<'monat' | 'liste'>('liste')
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1) })
  const [day, setDay] = useState<string | null>(null)
  const [edit, setEdit] = useState<ClubEvent | 'new' | null>(null)
  const [past, setPast] = useState(false)
  const today = isoDay()
  const from = view === 'monat' ? isoDay(month) : today
  const until = isoDay(new Date(month.getFullYear(), month.getMonth() + 1, 0))
  const state = useLoad(async () => {
    let query = supabase.from('events').select('*').eq('club_id', club!.id)
    if (view === 'monat') query = query.gte('event_date', from).lte('event_date', until)
    else query = past ? query.lt('event_date', today) : query.gte('event_date', today)
    const events = await q<ClubEvent[]>(query.order('event_date', { ascending: !(view === 'liste' && past) }).order('event_time').limit(200))
    const mine = events.length
      ? await q<Rsvp[]>(supabase.from('event_rsvps').select('*').eq('user_id', me.id).in('event_id', events.map((e) => e.id))) : []
    return { events, mine: new Map(mine.map((r) => [r.event_id, r.status])) }
  }, [view, view === 'monat' ? from : past, me.id, club!.id])

  const move = (by: number) => { setDay(null); setMonth(new Date(month.getFullYear(), month.getMonth() + by, 1)) }
  const list = (data: { events: ClubEvent[]; mine: Map<string, Rsvp['status']> }, events: ClubEvent[]) => (
    <div className="grid gap-3">
      {events.map((e) => <EventCard key={e.id} event={e} mine={data.mine.get(e.id)} onEdit={() => setEdit(e)} onChanged={state.reload} />)}
    </div>
  )
  return (
    <>
      <div className="flex gap-3">
        <div className="flex-1"><Tabs label="Ansicht" tabs={{ liste: 'Liste', monat: 'Kalender' }} value={view} onChange={setView} /></div>
        {isAdmin && <Button className="min-h-14" onClick={() => setEdit('new')}><LuPlus className="size-5" /> Termin</Button>}
      </div>
      {view === 'monat' && (
        <Card className="px-2!">
          <div className="flex items-center">
            <Button variant="ghost" className="px-0!" label="Voriger Monat" onClick={() => move(-1)}><LuChevronLeft className="size-6" /></Button>
            <h2 className="flex-1 text-center text-xl font-extrabold" aria-live="polite">{MONTHS[month.getMonth()]} {month.getFullYear()}</h2>
            <Button variant="ghost" className="px-0!" label="Nächster Monat" onClick={() => move(1)}><LuChevronRight className="size-6" /></Button>
          </div>
          <div className="grid grid-cols-7 text-center">
            {['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((d) => <span key={d} className="py-1 text-sm font-bold text-ink-soft">{d}</span>)}
            {Array.from({ length: (month.getDay() + 6) % 7 }, (_, i) => <span key={`x${i}`} />)}
            {Array.from({ length: Number(until.slice(8)) }, (_, i) => {
              const iso = `${from.slice(0, 8)}${String(i + 1).padStart(2, '0')}`
              const count = state.data?.events.filter((e) => e.event_date === iso).length ?? 0
              return (
                <button key={iso} type="button" aria-pressed={day === iso} onClick={() => setDay(day === iso ? null : iso)}
                  aria-label={`${fmtDate(iso)}${count ? `, ${count === 1 ? 'ein Termin' : `${count} Termine`}` : ''}`}
                  className={cx('m-0.5 flex min-h-12 flex-col items-center justify-center rounded-xl', count > 0 ? 'bg-honey-300 font-extrabold' : 'hover:bg-honey-100', iso === today && 'ring-2 ring-ink', day === iso && 'bg-ink text-honey-50')}>
                  {i + 1}
                </button>
              )
            })}
          </div>
        </Card>
      )}
      <Loaded state={state} text="Termine werden geladen …">
        {(data) => {
          const events = view === 'monat' && day ? data.events.filter((e) => e.event_date === day) : data.events
          if (events.length) return list(data, events)
          return <Empty title={day && view === 'monat' ? `Nichts am ${fmtDate(day)}` : 'Keine Termine'}
            text={view === 'liste' && past ? 'Es gibt noch keine vergangenen Termine.' : isAdmin ? 'Lege einen Termin an, damit die Mitglieder zusagen können.' : 'Hier steht gerade nichts an. Neue Termine erscheinen automatisch.'} />
        }}
      </Loaded>
      {view === 'liste' && <Button variant="soft" onClick={() => setPast(!past)}>{past ? 'Kommende Termine zeigen' : 'Vergangene Termine zeigen'}</Button>}
      {edit && <EventForm item={edit === 'new' ? null : edit} day={day} onClose={() => setEdit(null)} onSaved={state.reload} />}
    </>
  )
}

function EventCard({ event: e, mine, onEdit, onChanged }: { event: ClubEvent; mine?: Rsvp['status']; onEdit: () => void; onChanged: () => void }) {
  const { me, isAdmin } = useMe()
  const [showList, setShowList] = useState(false)
  const { busy, run } = useAction()
  const over = e.event_date < isoDay()
  const answer = async (status: Rsvp['status']) => {
    const ok = await run(() => q(supabase.from('event_rsvps').upsert({ event_id: e.id, user_id: me.id, status }, { onConflict: 'event_id,user_id' })))
    if (ok) { toast(status === 'attending' ? 'Du bist dabei' : 'Absage gespeichert'); onChanged() }
  }
  const remove = async () => {
    if (!(await confirmAction('Termin löschen?', `„${e.title}“ wird mit allen Zu- und Absagen entfernt.`))) return
    if (await run(() => q(supabase.from('events').delete().eq('id', e.id)))) { toast('Termin gelöscht'); onChanged() }
  }
  return (
    <Card>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="font-bold text-honey-700">{fmtDate(e.event_date)}{e.event_time && `, ${e.event_time.slice(0, 5)} Uhr`}</p>
          <h3 className="text-xl font-extrabold [overflow-wrap:anywhere]">{e.title}</h3>
          {e.location && <p className="flex items-center gap-1.5 text-ink-soft"><LuMapPin className="size-4 shrink-0" aria-label="Ort" /> {e.location}</p>}
        </div>
        {isAdmin && (
          <div className="-mr-2 -mt-2 flex">
            <Button variant="ghost" className="px-0!" label="Bearbeiten" onClick={onEdit}><LuPencil className="size-5" /></Button>
            <Button variant="ghost" className="px-0!" label="Löschen" onClick={remove}><LuTrash2 className="size-5" /></Button>
          </div>
        )}
      </div>
      {e.description && <p className="mt-2 max-w-prose whitespace-pre-line [overflow-wrap:anywhere]">{e.description}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {over ? <Badge tone="grey">Vorbei</Badge> : (
          <>
            <Button variant={mine === 'attending' ? 'dark' : 'soft'} disabled={busy} onClick={() => answer('attending')}>{mine === 'attending' && <LuCheck className="size-5" />} Ich komme</Button>
            <Button variant={mine === 'not_attending' ? 'dark' : 'soft'} disabled={busy} onClick={() => answer('not_attending')}>{mine === 'not_attending' && <LuX className="size-5" />} Ich komme nicht</Button>
          </>
        )}
        {isAdmin && <Button variant="ghost" onClick={() => setShowList(true)}>Rückmeldungen</Button>}
      </div>
      {showList && <RsvpList event={e} onClose={() => setShowList(false)} />}
    </Card>
  )
}

function RsvpList({ event, onClose }: { event: ClubEvent; onClose: () => void }) {
  const state = useLoad(async () => {
    const rows = await q<Rsvp[]>(supabase.from('event_rsvps').select('*').eq('event_id', event.id))
    const people = rows.length ? await q<{ id: string; full_name: string; email: string }[]>(supabase.from('profiles').select('id, full_name, email').in('id', rows.map((r) => r.user_id)).order('full_name')) : []
    return people.map((p) => ({ name: p.full_name || p.email, yes: rows.find((r) => r.user_id === p.id)!.status === 'attending' }))
  }, [event.id])
  return (
    <Modal title="Rückmeldungen" onClose={onClose}>
      <p className="mb-4 font-bold">{event.title}, {fmtDate(event.event_date)}</p>
      <Loaded state={state}>
        {(people) => people.length ? (
          <div className="grid gap-5 sm:grid-cols-2">
            {[true, false].map((yes) => {
              const group = people.filter((p) => p.yes === yes)
              return (
                <div key={String(yes)}>
                  <h3 className="text-lg font-extrabold">{yes ? 'Zugesagt' : 'Abgesagt'} ({group.length})</h3>
                  <ul>{group.map((p, i) => <li key={i} className="border-b border-honey-200 py-2">{p.name}</li>)}</ul>
                </div>
              )
            })}
          </div>
        ) : <Empty title="Noch keine Rückmeldung" text="Sobald Mitglieder zu- oder absagen, siehst du sie hier." />}
      </Loaded>
    </Modal>
  )
}

function EventForm({ item, day, onClose, onSaved }: { item: ClubEvent | null; day: string | null; onClose: () => void; onSaved: () => void }) {
  const { club } = useMe()
  const { f, set } = useForm({
    title: item?.title ?? '', date: item?.event_date ?? day ?? isoDay(), time: item?.event_time?.slice(0, 5) ?? '',
    location: item?.location ?? '', text: item?.description ?? '', notify: false,
  })
  const save = async () => {
    const row = { title: f.title.trim(), event_date: f.date, event_time: orNull(f.time), location: orNull(f.location), description: orNull(f.text) }
    const saved = await q<ClubEvent>(item
      ? supabase.from('events').update(row).eq('id', item.id).select().single()
      : supabase.from('events').insert({ ...row, club_id: club!.id }).select().single())
    onSaved()
    if (f.notify) await notifyMembers('event', saved.id, 'Termin gespeichert')
    else toast('Termin gespeichert')
  }
  return (
    <FormModal title={item ? 'Termin bearbeiten' : 'Termin anlegen'} onSave={save} onClose={onClose}>
      <TextField label="Titel" required value={f.title} onChange={set('title')} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Datum" type="date" required value={f.date} onChange={set('date')} />
        <TextField label="Uhrzeit" type="time" value={f.time} onChange={set('time')} />
      </div>
      <TextField label="Ort" value={f.location} onChange={set('location')} />
      <TextArea label="Beschreibung" value={f.text} onChange={set('text')} />
      {!item && <Check label="Mitglieder benachrichtigen" checked={f.notify} onChange={set('notify')} />}
    </FormModal>
  )
}

// ------------------------------------------------------------ Kontakte
function Contacts() {
  const { isAdmin, club } = useMe()
  const state = useLoad(() => q<Contact[]>(supabase.from('contacts').select('*').eq('club_id', club!.id).order('created_at')), [club!.id])
  const [edit, setEdit] = useState<Contact | 'new' | null>(null)
  const { run } = useAction()
  const remove = async (c: Contact) => {
    if (!(await confirmAction('Kontakt löschen?', `${c.name} wird aus der Liste entfernt.`))) return
    const ok = await run(async () => {
      await q(supabase.from('contacts').delete().eq('id', c.id))
      if (c.photo_path) await removeImages('contact-photos', [c.photo_path])
    })
    if (ok) { toast('Kontakt gelöscht'); state.reload() }
  }
  const linkClass = 'flex min-h-12 min-w-0 items-center gap-3 rounded-xl bg-honey-100 px-3 font-bold [overflow-wrap:anywhere] hover:bg-honey-200'
  return (
    <>
      {isAdmin && <Button full onClick={() => setEdit('new')}><LuPlus className="size-5" /> Kontakt anlegen</Button>}
      <Loaded state={state} text="Kontakte werden geladen …">
        {(list) => list.length ? (
          <ul className="grid gap-3 sm:grid-cols-2">
            {list.map((c) => (
              <li key={c.id}>
                <Card className="h-full">
                  <div className="flex items-center gap-4">
                    <Avatar bucket="contact-photos" path={c.photo_path} name={c.name} className="size-20" />
                    <div className="min-w-0 flex-1"><h3 className="text-xl font-extrabold [overflow-wrap:anywhere]">{c.name}</h3><p className="text-ink-soft">{c.position}</p></div>
                  </div>
                  <div className="mt-4 grid gap-2">
                    {c.phone && <a className={linkClass} href={`tel:${c.phone.replace(/[^+\d]/g, '')}`}><LuPhone className="size-5 shrink-0" aria-label="Anrufen" /> {c.phone}</a>}
                    {c.email && <a className={linkClass} href={`mailto:${c.email}`}><LuMail className="size-5 shrink-0" aria-label="E-Mail schreiben" /> {c.email}</a>}
                  </div>
                  {isAdmin && (
                    <div className="mt-2 flex gap-2">
                      <Button variant="ghost" onClick={() => setEdit(c)}><LuPencil className="size-5" /> Bearbeiten</Button>
                      <Button variant="ghost" onClick={() => remove(c)}><LuTrash2 className="size-5" /> Löschen</Button>
                    </div>
                  )}
                </Card>
              </li>
            ))}
          </ul>
        ) : <Empty title="Noch keine Kontakte" text={isAdmin ? 'Trage Vorstand, Bienensachverständige und andere Ansprechpersonen ein.' : 'Dein Verein hat noch keine Ansprechpersonen eingetragen.'} />}
      </Loaded>
      {edit && <ContactForm item={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={state.reload} />}
    </>
  )
}

function ContactForm({ item, onClose, onSaved }: { item: Contact | null; onClose: () => void; onSaved: () => void }) {
  const { club } = useMe()
  const { f, set } = useForm({ name: item?.name ?? '', position: item?.position ?? '', phone: item?.phone ?? '', email: item?.email ?? '' })
  const [file, setFile] = useState<File | null>(null)
  const [keep, setKeep] = useState(true)
  const save = async () => {
    const photo_path = file ? await uploadImage('contact-photos', club!.id, file, 512) : keep ? item?.photo_path ?? null : null
    const row = { name: f.name.trim(), position: f.position.trim(), phone: orNull(f.phone), email: orNull(f.email), photo_path }
    await q(item ? supabase.from('contacts').update(row).eq('id', item.id) : supabase.from('contacts').insert({ ...row, club_id: club!.id }))
    if (item?.photo_path && item.photo_path !== photo_path) await removeImages('contact-photos', [item.photo_path])
    toast('Kontakt gespeichert')
    onSaved()
  }
  return (
    <FormModal title={item ? 'Kontakt bearbeiten' : 'Kontakt anlegen'} onSave={save} onClose={onClose}>
      <TextField label="Name" required maxLength={120} value={f.name} onChange={set('name')} />
      <TextField label="Funktion" required placeholder="z. B. 1. Vorsitz" value={f.position} onChange={set('position')} />
      <TextField label="Telefon" type="tel" value={f.phone} onChange={set('phone')} />
      <TextField label="E-Mail" type="email" value={f.email} onChange={set('email')} />
      <div className="flex flex-wrap items-center gap-3">
        <FilePick label={file || (keep && item?.photo_path) ? 'Foto ändern' : 'Foto wählen'} onFiles={([x]) => setFile(x)} />
        {file && <span className="min-w-0 [overflow-wrap:anywhere]">{file.name}</span>}
        {!file && keep && item?.photo_path && <Button variant="ghost" onClick={() => setKeep(false)}>Foto entfernen</Button>}
      </div>
    </FormModal>
  )
}

// ------------------------------------------------------------ Sammelbestellungen
export const isOpen = (o: FeedOrder) => o.status === 'open' && new Date(o.deadline) > new Date()
export const OrderBadge = ({ order }: { order: FeedOrder }) => <Badge tone={isOpen(order) ? 'green' : 'grey'}>{isOpen(order) ? 'Offen' : 'Geschlossen'}</Badge>

function Orders() {
  const { isAdmin, club } = useMe()
  const state = useLoad(() => q<FeedOrder[]>(supabase.from('feed_orders').select('*').eq('club_id', club!.id).order('deadline', { ascending: false }).limit(100)), [club!.id])
  const [creating, setCreating] = useState(false)
  return (
    <>
      {isAdmin && <Button full onClick={() => setCreating(true)}><LuPlus className="size-5" /> Sammelbestellung anlegen</Button>}
      <Loaded state={state} text="Bestellungen werden geladen …">
        {(list) => list.length ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {list.map((o) => (
              <Link key={o.id} to={`/verein/bestellung/${o.id}`} className="rounded-2xl bg-white p-4 ring-1 ring-honey-200 hover:ring-2 hover:ring-honey-500">
                <div className="flex items-start justify-between gap-3"><h3 className="min-w-0 text-xl font-extrabold [overflow-wrap:anywhere]">{o.title}</h3><OrderBadge order={o} /></div>
                <p className="mt-1 text-ink-soft">Bestellen bis {fmtDateTime(o.deadline)}</p>
              </Link>
            ))}
          </div>
        ) : <Empty title="Keine Sammelbestellung" text={isAdmin ? 'Lege eine Bestellung mit Artikeln, Preisen und Frist an.' : 'Sobald dein Verein Futter bestellt, kannst du hier deine Mengen eintragen.'} />}
      </Loaded>
      {creating && <OrderForm onClose={() => setCreating(false)} onSaved={state.reload} />}
    </>
  )
}

interface Row { key: string; id?: string; name: string; unit: string; price: string }
const newRow = (): Row => ({ key: crypto.randomUUID(), name: '', unit: 'kg', price: '' })

export function OrderForm({ order, products = [], ordered = new Set(), onClose, onSaved }: {
  order?: FeedOrder; products?: FeedProduct[]; ordered?: Set<string>; onClose: () => void; onSaved: () => void
}) {
  const { club } = useMe()
  const inTwoWeeks = new Date(Date.now() + 14 * 86400_000)
  inTwoWeeks.setHours(20, 0, 0, 0)
  const { f, set } = useForm({ title: order?.title ?? '', text: order?.description ?? '', deadline: toLocalInput(order?.deadline ?? inTwoWeeks.toISOString()), notify: false })
  const [rows, setRows] = useState<Row[]>(products.length ? products.map((p) => ({ key: p.id, id: p.id, name: p.name, unit: p.unit, price: numText(p.price) })) : [newRow()])
  const patch = (key: string, part: Partial<Row>) => setRows(rows.map((r) => (r.key === key ? { ...r, ...part } : r)))
  const save = async () => {
    const deadline = new Date(f.deadline)
    if (!order && deadline <= new Date()) throw new UserError('Die Frist muss in der Zukunft liegen.')
    const items = rows.filter((r) => r.name.trim() || r.price.trim()).map((r) => {
      if (!r.name.trim()) throw new UserError('Bitte gib jedem Artikel einen Namen.')
      return { id: r.id, name: r.name.trim(), unit: r.unit.trim() || 'kg', price: requireNum(r.price, `Preis für ${r.name}`) }
    })
    if (!items.length) throw new UserError('Füge mindestens einen Artikel hinzu.')
    const head = { title: f.title.trim(), description: orNull(f.text), deadline: deadline.toISOString() }
    let id = order?.id
    if (id) await q(supabase.from('feed_orders').update(head).eq('id', id).select().single())
    else id = (await q<FeedOrder>(supabase.from('feed_orders').insert({ ...head, club_id: club!.id }).select().single())).id
    try {
      const fresh = items.filter((i) => !i.id).map(({ name, unit, price }) => ({ order_id: id, name, unit, price }))
      if (fresh.length) await q(supabase.from('feed_order_products').insert(fresh))
      for (const { id: pid, ...values } of items.filter((i) => i.id)) await q(supabase.from('feed_order_products').update(values).eq('id', pid))
      const gone = products.filter((p) => !items.some((i) => i.id === p.id)).map((p) => p.id)
      if (gone.length) await q(supabase.from('feed_order_products').delete().in('id', gone))
    } catch (e) {
      if (!order) await supabase.from('feed_orders').delete().eq('id', id) // keine leere Bestellung zurücklassen
      throw e
    }
    onSaved()
    if (f.notify) await notifyMembers('feed_order', id!, 'Bestellung gespeichert')
    else toast('Bestellung gespeichert')
  }
  return (
    <FormModal title={order ? 'Bestellung bearbeiten' : 'Sammelbestellung anlegen'} onSave={save} onClose={onClose}>
      <TextField label="Titel" required placeholder="z. B. Winterfutter 2027" value={f.title} onChange={set('title')} />
      <TextField label="Bestellfrist" type="datetime-local" required value={f.deadline} onChange={set('deadline')} />
      <TextArea label="Hinweise" rows={2} value={f.text} onChange={set('text')} />
      <fieldset className="grid gap-3">
        <legend className="mb-2 text-lg font-extrabold">Artikel</legend>
        {rows.map((r) => (
          <div key={r.key} className="grid gap-3 rounded-2xl bg-white p-3 ring-1 ring-honey-200">
            <TextField label="Artikel" value={r.name} onChange={(name) => patch(r.key, { name })} />
            <div className="grid grid-cols-[1fr_1fr_auto] items-end gap-3">
              <TextField label="Einheit" maxLength={30} value={r.unit} onChange={(unit) => patch(r.key, { unit })} />
              <TextField label="Preis je Einheit" decimal suffix="€" value={r.price} onChange={(price) => patch(r.key, { price })} />
              <Button variant="ghost" className="px-0!" label={r.id && ordered.has(r.id) ? 'Schon bestellt, kann nicht entfernt werden' : 'Artikel entfernen'}
                disabled={rows.length === 1 || Boolean(r.id && ordered.has(r.id))} onClick={() => setRows(rows.filter((x) => x.key !== r.key))}><LuTrash2 className="size-5" /></Button>
            </div>
          </div>
        ))}
        <Button variant="soft" onClick={() => setRows([...rows, newRow()])}><LuPlus className="size-5" /> Weiterer Artikel</Button>
      </fieldset>
      {!order && <Check label="Mitglieder benachrichtigen" checked={f.notify} onChange={set('notify')} />}
    </FormModal>
  )
}
