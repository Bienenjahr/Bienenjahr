import { useRef, useState } from 'react'
import { LuFlag, LuMail, LuMapPin, LuPencil, LuPhone, LuPlus, LuRefreshCw, LuTrash2, LuX } from 'react-icons/lu'
import { AD_CATEGORIES, AD_DAYS, expired, loadAds, loadReports, PRICE_KINDS, priceText, running } from '../lib/ads'
import type { Ad } from '../lib/ads'
import { useMe } from '../lib/auth'
import { authorNames, callFunction, q, removeImages, uploadImage, useLoad } from '../lib/data'
import { fmtDate, isoDay, numText, orNull, requireNum, UserError } from '../lib/format'
import { Link, navigate } from '../lib/router'
import { supabase } from '../lib/supabase'
import { Badge, Button, Card, Check, confirmAction, Empty, FilePick, FormModal, Loaded, Photo, SearchField, Select, Tabs, TextArea, TextField, toast, useAction, useForm } from '../components/ui'
import { Page } from '../components/Layout'

const LIST = '/hilfe/anzeigen'

function AdBadges({ ad, mine }: { ad: Ad; mine: boolean }) {
  return (
    <>
      {ad.status === 'reserved' && <Badge tone="hive">Reserviert</Badge>}
      {ad.status === 'sold' && <Badge tone="grey">Verkauft</Badge>}
      {ad.status !== 'sold' && expired(ad) && <Badge tone="red">Abgelaufen</Badge>}
      {ad.scope === 'club' ? <Badge>Nur im Verein</Badge> : mine && <Badge>Ganze App</Badge>}
    </>
  )
}
const Price = ({ ad }: { ad: Ad }) => <span><b className="text-lg font-black">{priceText(ad)}</b>{ad.price_kind === 'negotiable' && <span className="text-ink-soft"> Verhandlungsbasis</span>}{ad.price_kind === 'fixed' && <span className="text-ink-soft"> Festpreis</span>}</span>

/** Reiter „Kleinanzeigen“ im Bereich Info. Was jemand sieht, entscheidet die Datenbank. */
export function Ads() {
  const { me } = useMe()
  const [show, setShow] = useState<'alle' | 'eigene'>('alle')
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [writing, setWriting] = useState(false)
  const state = useLoad(loadAds, [])
  return (
    <>
      <Button full onClick={() => setWriting(true)}><LuPlus className="size-5" /> Anzeige aufgeben</Button>
      <Tabs label="Anzeigen" tabs={{ alle: 'Alle Anzeigen', eigene: 'Meine Anzeigen' }} value={show} onChange={setShow} />
      {show === 'alle' && <SearchField label="Anzeigen durchsuchen" value={search} onChange={setSearch} />}
      {show === 'alle' && <Select label="Kategorie" options={AD_CATEGORIES} empty="Alle Kategorien" value={category} onChange={setCategory} />}
      <Loaded state={state} text="Anzeigen werden geladen …">
        {(all) => {
          const term = search.trim().toLowerCase(), open = all.filter(running)
          const list = show === 'eigene' ? all.filter((a) => a.owner_id === me.id) : open.filter((a) => (!category || a.category === category) && `${a.title} ${a.body} ${a.place ?? ''}`.toLowerCase().includes(term))
          if (!list.length) {
            if (show === 'eigene') return <Empty title="Du hast noch keine Anzeige" text="Etwas übrig? Mit Foto und Preis ist eine Anzeige schnell aufgegeben." />
            return open.length ? <Empty title="Nichts gefunden" text="Versuche ein anderes Stichwort oder eine andere Kategorie." /> : <Empty title="Noch keine Anzeigen" text="Hier kannst du Beuten, Geräte, Völker und mehr verkaufen oder verschenken." />
          }
          return (
            <ul className="grid gap-3 md:grid-cols-2">
              {list.map((a) => (
                <li key={a.id}>
                  <Link to={`/hilfe/anzeige/${a.id}`} className="flex h-full min-w-0 items-start gap-3 rounded-2xl bg-white p-3 ring-1 ring-honey-200 hover:ring-2 hover:ring-honey-500">
                    {a.photos[0] && <Photo bucket="ads" path={a.photos[0]} alt="" className="size-24 shrink-0 rounded-xl" />}
                    <span className="grid min-w-0 flex-1 gap-1">
                      <b className="text-lg font-extrabold leading-snug [overflow-wrap:anywhere]">{a.title}</b>
                      <Price ad={a} />
                      <span className="text-sm text-ink-soft [overflow-wrap:anywhere]">{a.place && `${a.place}, `}{fmtDate(a.created_at)}</span>
                      <span className="flex flex-wrap gap-1.5 empty:hidden"><AdBadges ad={a} mine={a.owner_id === me.id} /></span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )
        }}
      </Loaded>
      {writing && <AdForm onClose={() => setWriting(false)} onSaved={(id) => navigate(`/hilfe/anzeige/${id}`)} />}
    </>
  )
}

export function AdDetail({ id }: { id: string }) {
  const { me, club, clubAdmin, role } = useMe()
  const [dialog, setDialog] = useState<'edit' | 'report' | null>(null)
  const { busy, run } = useAction()
  const state = useLoad(async () => {
    const ad = await q<Ad | null>(supabase.from('ads').select('*').eq('id', id).maybeSingle())
    if (!ad) return { ad, reports: [], nameOf: () => '' }
    const reports = (await loadReports()).filter((r) => r.ad_id === id)
    return { ad, reports, nameOf: await authorNames([ad.owner_id, ...reports.map((r) => r.reporter_id)]) }
  }, [id])
  const change = (values: Partial<Ad>, text: string) => run(async () => {
    await q(supabase.from('ads').update(values).eq('id', id).select().single())
    toast(text)
    await state.reload()
  })
  const extend = () => { const d = new Date(); d.setDate(d.getDate() + AD_DAYS); return isoDay(d) }
  const remove = async (ad: Ad) => {
    if (!(await confirmAction('Anzeige löschen?', `„${ad.title}“ wird mit allen Fotos entfernt.`))) return
    if (await run(() => q(supabase.from('ads').delete().eq('id', id)))) { removeImages('ads', ad.photos); toast('Anzeige gelöscht'); navigate(LIST, true) }
  }
  const settle = () => run(async () => { await q(supabase.from('ad_reports').delete().eq('ad_id', id)); toast('Meldung erledigt'); await state.reload() })
  return (
    <Page title={state.data?.ad?.title ?? 'Anzeige'} back={{ to: LIST, label: 'Kleinanzeigen' }}>
      <Loaded state={state} text="Anzeige wird geladen …">
        {({ ad, reports, nameOf }) => {
          if (!ad) return <Empty title="Anzeige nicht mehr da" text="Sie ist verkauft, abgelaufen oder gelöscht."><Button onClick={() => navigate(LIST, true)}>Zu den Kleinanzeigen</Button></Empty>
          const mine = ad.owner_id === me.id, manages = !mine && (role === 'global_admin' || clubAdmin)
          const others = reports.filter((r) => r.reporter_id !== me.id), reported = reports.some((r) => r.reporter_id === me.id)
          const about = `Deine Anzeige „${ad.title}“`
          return (
            <>
              {manages && others.length > 0 && (
                <div className="grid gap-2 rounded-2xl bg-alarm-soft p-4">
                  <h2 className="flex items-center gap-2 text-lg font-extrabold text-alarm"><LuFlag className="size-5" aria-hidden /> Gemeldet</h2>
                  {others.map((r) => <p key={r.reporter_id} className="whitespace-pre-line [overflow-wrap:anywhere]"><b>{nameOf(r.reporter_id)}, {fmtDate(r.created_at)}:</b> {r.reason}</p>)}
                  <p>Verstößt die Anzeige gegen Regeln, lösche sie unten. Sonst:</p>
                  <div><Button variant="soft" busy={busy} onClick={settle}>Meldung erledigt</Button></div>
                </div>
              )}
              {ad.photos.length > 0 && (
                <div className="flex snap-x gap-2 overflow-x-auto" aria-label="Fotos">
                  {ad.photos.map((p, i) => <Photo key={p} bucket="ads" path={p} alt={`Foto ${i + 1} zu ${ad.title}`} className={ad.photos.length > 1 ? 'h-64 w-[85%] shrink-0 snap-start rounded-2xl md:h-80 md:w-96' : 'max-h-96 min-h-40 w-full rounded-2xl'} />)}
                </div>
              )}
              <Card>
                <div className="flex flex-wrap items-center gap-1.5"><Badge>{ad.category}</Badge><AdBadges ad={ad} mine={mine} /></div>
                <p className="mt-3 [&_b]:text-3xl"><Price ad={ad} /></p>
                <p className="mt-3 max-w-prose whitespace-pre-line [overflow-wrap:anywhere]">{ad.body}</p>
                {ad.place && <p className="mt-3 flex items-center gap-2"><LuMapPin className="size-5 shrink-0 text-honey-500" aria-hidden /> <span className="min-w-0 [overflow-wrap:anywhere]">{ad.place}</span></p>}
                <p className="mt-3 text-sm text-ink-soft">Von {mine ? 'dir' : nameOf(ad.owner_id)}, {fmtDate(ad.created_at)}. {expired(ad) ? 'Abgelaufen' : 'Läuft'} am {fmtDate(ad.expires_on)}{!expired(ad) && ' ab'}.</p>
              </Card>
              {mine ? (
                <div className="grid gap-2">
                  {expired(ad) && ad.status !== 'sold' && <p className="rounded-xl bg-honey-100 p-3 font-bold">Die Anzeige ist abgelaufen, andere sehen sie nicht mehr.</p>}
                  {(expired(ad) || ad.expires_on < extend()) && ad.status !== 'sold' && <Button variant={expired(ad) ? 'primary' : 'soft'} full disabled={busy} onClick={() => change({ expires_on: extend() }, `Verlängert bis ${fmtDate(extend())}`)}><LuRefreshCw className="size-5" /> Um {AD_DAYS} Tage verlängern</Button>}
                  <div className="grid grid-cols-2 gap-2">
                    {ad.status === 'sold' ? <Button variant="soft" className="col-span-2" disabled={busy} onClick={() => change({ status: 'active' }, 'Anzeige ist wieder sichtbar')}>Doch nicht verkauft</Button> : (
                      <>
                        <Button variant="soft" className="px-2!" disabled={busy} onClick={() => change({ status: ad.status === 'reserved' ? 'active' : 'reserved' }, ad.status === 'reserved' ? 'Wieder frei' : 'Als reserviert markiert')}>{ad.status === 'reserved' ? 'Wieder frei' : 'Reserviert'}</Button>
                        <Button className="px-2!" disabled={busy} onClick={() => change({ status: 'sold' }, 'Als verkauft markiert. Andere sehen die Anzeige nicht mehr.')}>{ad.price === null ? 'Vergeben' : 'Verkauft'}</Button>
                      </>
                    )}
                  </div>
                  <Button variant="soft" full disabled={busy} onClick={() => setDialog('edit')}><LuPencil className="size-5" /> Bearbeiten</Button>
                </div>
              ) : (
                <Card>
                  <h2 className="mb-3 text-xl font-extrabold">Kontakt zu {nameOf(ad.owner_id)}</h2>
                  <div className="grid gap-2 [&>a]:flex [&>a]:min-h-12 [&>a]:min-w-0 [&>a]:items-center [&>a]:justify-center [&>a]:gap-2 [&>a]:rounded-xl [&>a]:bg-honey-400 [&>a]:px-3 [&>a]:font-bold [&>a]:[overflow-wrap:anywhere]">
                    {ad.phone && <a href={`tel:${ad.phone.replace(/[^\d+]/g, '')}`}><LuPhone className="size-5 shrink-0" aria-label="Anrufen" /> {ad.phone}</a>}
                    {ad.email && <a href={`mailto:${ad.email}?subject=${encodeURIComponent(about)}`}><LuMail className="size-5 shrink-0" aria-label="E-Mail schreiben" /> <span className="min-w-0">{ad.email}</span></a>}
                  </div>
                  <p className="mt-3 text-sm text-ink-soft">Kauf, Bezahlung und Abholung macht ihr direkt miteinander aus. Zahle nichts im Voraus an Unbekannte.</p>
                </Card>
              )}
              {!mine && (reported ? <p className="text-ink-soft">Du hast diese Anzeige gemeldet. Ein Admin sieht sie sich an.</p>
                : <Button variant="ghost" full onClick={() => setDialog('report')}><LuFlag className="size-5" /> Anzeige melden</Button>)}
              {(mine || manages) && <DeleteButton busy={busy} mine={mine} ad={ad} clubId={club?.id ?? null} isGlobal={role === 'global_admin'} onDelete={() => remove(ad)} />}
              {dialog === 'edit' && <AdForm ad={ad} onClose={() => setDialog(null)} onSaved={state.reload} />}
              {dialog === 'report' && <ReportForm ad={ad} onClose={() => setDialog(null)} onSaved={state.reload} />}
            </>
          )
        }}
      </Loaded>
    </Page>
  )
}

/** Vereins-Admins sind nur für Anzeigen aus dem eigenen Verein zuständig, in der ganzen App für keine anderen */
function DeleteButton({ ad, mine, isGlobal, clubId, busy, onDelete }: { ad: Ad; mine: boolean; isGlobal: boolean; clubId: string | null; busy: boolean; onDelete: () => void }) {
  const allowed = useLoad(async () => mine || isGlobal || (await q<{ club_id: string | null }[]>(supabase.from('user_roles').select('club_id').eq('user_id', ad.owner_id))).some((r) => r.club_id !== null && r.club_id === clubId), [ad.owner_id, mine, isGlobal, clubId])
  if (!allowed.data) return null
  return <Button variant="ghost" full disabled={busy} className="text-alarm!" onClick={onDelete}><LuTrash2 className="size-5" /> Anzeige löschen</Button>
}

function ReportForm({ ad, onClose, onSaved }: { ad: Ad; onClose: () => void; onSaved: () => void }) {
  const [reason, setReason] = useState('')
  return (
    <FormModal title="Anzeige melden" submit="Melden" onClose={onClose} onSave={async () => {
      await q(supabase.from('ad_reports').insert({ ad_id: ad.id, reason: reason.trim() }))
      callFunction('notify', { type: 'ad_report', id: ad.id }).catch(() => undefined)
      toast('Danke. Ein Admin sieht sich die Anzeige an.')
      onSaved()
    }}>
      <TextArea label="Was stimmt nicht?" required rows={4} maxLength={500} hint="Das lesen nur die Admins, zusammen mit deinem Namen." value={reason} onChange={setReason} />
    </FormModal>
  )
}

function AdForm({ ad, onClose, onSaved }: { ad?: Ad; onClose: () => void; onSaved: (id: string) => void }) {
  const { me, club } = useMe()
  const { f, set } = useForm({
    title: ad?.title ?? '', category: ad?.category ?? '', body: ad?.body ?? '', kind: ad?.price_kind ?? 'fixed' as Ad['price_kind'], price: ad?.price == null ? '' : numText(ad.price),
    scope: ad?.scope ?? (club ? 'club' : 'app') as Ad['scope'], place: ad?.place ?? '', phone: ad?.phone ?? '', email: ad ? ad.email ?? '' : me.email,
  })
  const [photos, setPhotos] = useState(ad?.photos ?? [])
  const [allowed, setAllowed] = useState(Boolean(ad))
  const { busy, run } = useAction()
  const added = useRef<string[]>([]), saved = useRef(false), draftId = useRef(crypto.randomUUID())
  const addPhotos = (files: File[]) => run(async () => {
    for (const file of files.slice(0, 5 - photos.length)) { const path = await uploadImage('ads', me.id, file, 1280); added.current.push(path); setPhotos((old) => [...old, path]) }
    if (files.length > 5 - photos.length) toast('Höchstens fünf Fotos je Anzeige')
  })
  const save = async () => {
    if (busy) throw new UserError('Einen Moment, die Fotos werden noch hochgeladen.')
    if (!f.phone.trim() && !f.email.trim()) throw new UserError('Gib eine Telefonnummer oder eine E-Mail-Adresse an, damit man dich erreicht.')
    if (f.phone.trim() && f.phone.replace(/\D/g, '').length < 5) throw new UserError('Die Telefonnummer ist zu kurz.')
    if (!allowed) throw new UserError('Bitte setze den Haken bei „Die Fotos sind von mir“.')
    const row = {
      title: f.title.trim(), category: f.category, body: f.body.trim(), price_kind: f.kind, price: f.kind === 'free' ? null : requireNum(f.price, 'Preis', { min: 0.01, max: 99999 }),
      scope: f.scope, place: orNull(f.place), phone: orNull(f.phone), email: orNull(f.email), photos,
    }
    const result = await q<Ad>(ad ? supabase.from('ads').update(row).eq('id', ad.id).select().single() : supabase.from('ads').insert({ id: draftId.current, ...row }).select().single())
    saved.current = true
    removeImages('ads', [...(ad?.photos ?? []), ...added.current].filter((p) => !photos.includes(p)))
    toast(ad ? 'Anzeige gespeichert' : 'Anzeige ist online')
    onSaved(result.id)
  }
  const close = () => { if (!saved.current) removeImages('ads', added.current); onClose() }
  return (
    <FormModal title={ad ? 'Anzeige bearbeiten' : 'Anzeige aufgeben'} submit={ad ? 'Speichern' : 'Veröffentlichen'} onSave={save} onClose={close}>
      <TextField label="Was bietest du an?" required maxLength={100} placeholder="z. B. 3 Zander-Beuten" value={f.title} onChange={set('title')} />
      <Select label="Kategorie" required options={AD_CATEGORIES} empty="Bitte wählen" value={f.category} onChange={set('category')} />
      <TextArea label="Beschreibung" required rows={5} maxLength={3000} hint="Zustand, Alter, Maße und was dazugehört." value={f.body} onChange={set('body')} />
      <div className="grid gap-2">
        <p className="font-bold">Fotos <span className="font-normal text-ink-soft">(bis zu fünf)</span></p>
        {photos.length > 0 && (
          <div className="grid grid-cols-3 gap-2">
            {photos.map((p, i) => (
              <div key={p} className="relative"><Photo bucket="ads" path={p} alt={`Foto ${i + 1}`} className="aspect-square w-full rounded-xl" />
                <button type="button" aria-label={`Foto ${i + 1} entfernen`} onClick={() => setPhotos(photos.filter((x) => x !== p))} className="absolute right-0 top-0 flex size-12 items-start justify-end p-1"><span className="rounded-full bg-ink p-1.5 text-white"><LuX className="size-5" /></span></button></div>
            ))}
          </div>
        )}
        {photos.length < 5 && <FilePick label="Fotos hinzufügen" multiple busy={busy} onFiles={addPhotos} />}
      </div>
      <Select label="Preis" options={PRICE_KINDS} value={f.kind} onChange={(v) => set('kind')(v as Ad['price_kind'])} />
      {f.kind !== 'free' && <TextField label={f.kind === 'fixed' ? 'Festpreis' : 'Preisvorstellung'} decimal suffix="€" required value={f.price} onChange={set('price')} />}
      {club ? <Select label="Wer sieht die Anzeige?" options={{ club: 'Nur mein Verein', app: 'Alle in der ganzen App' }} value={f.scope} onChange={(v) => set('scope')(v as Ad['scope'])} />
        : <p className="rounded-xl bg-honey-100 p-3">Deine Anzeige sehen alle, die in der App angemeldet sind.</p>}
      <TextField label="Ort" maxLength={100} placeholder="z. B. Haiger" hint="Am besten nur der Ort, ohne Straße." value={f.place} onChange={set('place')} />
      <fieldset className="grid gap-3">
        <legend className="mb-2 font-bold">So erreicht man dich</legend>
        <TextField label="Telefon" type="tel" autoComplete="tel" value={f.phone} onChange={set('phone')} />
        <TextField label="E-Mail" type="email" autoComplete="email" value={f.email} onChange={set('email')} />
        <p className="text-sm text-ink-soft">Eine Angabe genügt. {f.scope === 'club' ? 'Alle in deinem Verein sehen sie' : 'Alle in der App sehen sie'} mit deinem Namen, solange die Anzeige läuft.</p>
      </fieldset>
      <Check label="Die Fotos sind von mir, und ich darf anbieten, was hier steht. Arzneimittel, auch Varroamittel, sind nicht erlaubt." checked={allowed} onChange={setAllowed} />
      {f.category === AD_CATEGORIES[0] && <p className="rounded-xl bg-honey-100 p-3">Denk bei Bienen an das Gesundheitszeugnis. Dein Veterinäramt sagt dir, was du brauchst.</p>}
      {!ad && <p className="text-sm text-ink-soft">Die Anzeige läuft {AD_DAYS} Tage. Danach kannst du sie verlängern.</p>}
    </FormModal>
  )
}
