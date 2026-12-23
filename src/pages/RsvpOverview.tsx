import { useEffect, useState } from 'react'
import { LuCheck, LuChevronDown, LuCircleHelp, LuDownload, LuFileText, LuMapPin, LuShare2, LuX } from 'react-icons/lu'
import { useMe } from '../lib/auth'
import { q, useLoad } from '../lib/data'
import { fmtDate, isoDay } from '../lib/format'
import { canShare, saveFile, shareFile } from '../lib/saveFile'
import { supabase } from '../lib/supabase'
import type { ClubEvent, Rsvp } from '../lib/types'
import { firstOfMonth, MonthCalendar, monthRange } from '../components/MonthCalendar'
import { Badge, Button, Card, cx, Empty, Loaded, useAction } from '../components/ui'

interface Answers { yes: string[]; no: string[]; open: string[] }
const byName = (a: string, b: string) => a.localeCompare(b, 'de')

/** Kalender für Admins: Zu- und Absagen je Tag, darunter je Termin mit Namen */
export function RsvpOverview() {
  const { club } = useMe()
  const [month, setMonth] = useState<Date | null>(null)
  const [day, setDay] = useState<string | null>(null)
  // Mit dem Monat des nächsten Termins beginnen, damit nicht zuerst ein leeres Blatt erscheint
  useEffect(() => {
    let live = true
    q<{ event_date: string }[]>(supabase.from('events').select('event_date').eq('club_id', club!.id).gte('event_date', isoDay()).order('event_date').limit(1))
      .catch(() => []).then((next) => { if (live) setMonth(firstOfMonth(next[0] ? new Date(`${next[0].event_date}T12:00:00`) : new Date())) })
    return () => { live = false }
  }, [club!.id])
  const state = useLoad(async () => {
    if (!month) return null
    const { from, until } = monthRange(month)
    const events = await q<ClubEvent[]>(supabase.from('events').select('*').eq('club_id', club!.id).gte('event_date', from).lte('event_date', until).order('event_date').order('event_time').limit(200))
    const [rows, roles] = await Promise.all([
      events.length ? q<Rsvp[]>(supabase.from('event_rsvps').select('*').in('event_id', events.map((e) => e.id))) : [],
      q<{ user_id: string }[]>(supabase.from('user_roles').select('user_id').eq('club_id', club!.id)),
    ])
    const ids = [...new Set([...roles.map((r) => r.user_id), ...rows.map((r) => r.user_id)])]
    const people = ids.length ? await q<{ id: string; full_name: string; email: string; status: string }[]>(supabase.from('profiles').select('id, full_name, email, status').in('id', ids)) : []
    const name = new Map(people.map((p) => [p.id, p.full_name || p.email]))
    const members = people.filter((p) => p.status === 'active' && roles.some((r) => r.user_id === p.id)).map((p) => p.id)
    const label = (id: string) => name.get(id) ?? 'Nicht mehr im Verein'
    return events.map((event) => {
      const mine = rows.filter((r) => r.event_id === event.id), said = new Set(mine.map((r) => r.user_id))
      const pick = (status: Rsvp['status']) => mine.filter((r) => r.status === status).map((r) => label(r.user_id)).sort(byName)
      return { event, yes: pick('attending'), no: pick('not_attending'), open: members.filter((id) => !said.has(id)).map(label).sort(byName) }
    })
  }, [month?.getTime(), club!.id])
  if (!month) return <Loaded state={{ data: null, error: null, loading: true, reload: async () => undefined }} text="Termine werden geladen …">{() => null}</Loaded>
  const about = (iso: string) => {
    const list = state.data?.filter((x) => x.event.event_date === iso) ?? []
    if (!list.length) return null
    const yes = list.reduce((n, x) => n + x.yes.length, 0), no = list.reduce((n, x) => n + x.no.length, 0)
    return {
      label: `${list.map((x) => x.event.title).join(' und ')}, ${yes} zugesagt, ${no} abgesagt`,
      extra: (
        <span className="grid text-xs leading-tight" aria-hidden>
          <span className="flex items-center justify-center gap-0.5"><LuCheck className="size-3" />{yes}</span>
          <span className="flex items-center justify-center gap-0.5"><LuX className="size-3" />{no}</span>
        </span>
      ),
    }
  }
  return (
    <>
      <MonthCalendar month={month} onMonth={setMonth} day={day} onDay={setDay} about={about} />
      <p className="flex flex-wrap gap-x-4 text-ink-soft"><span className="inline-flex items-center gap-1"><LuCheck className="size-4" aria-hidden /> zugesagt</span><span className="inline-flex items-center gap-1"><LuX className="size-4" aria-hidden /> abgesagt</span><span>Tippe auf einen Tag, um nur diesen zu sehen.</span></p>
      <Loaded state={state} text="Rückmeldungen werden geladen …">
        {(all) => {
          const list = day ? all!.filter((x) => x.event.event_date === day) : all!
          return list.length ? <div className="grid gap-3">{list.map((x) => <EventAnswers key={x.event.id} {...x} />)}</div>
            : <Empty title={day ? `Nichts am ${fmtDate(day)}` : 'Keine Termine in diesem Monat'} text="Mit den Pfeilen über dem Kalender wechselst du den Monat." />
        }}
      </Loaded>
    </>
  )
}

function EventAnswers({ event: e, yes, no, open }: { event: ClubEvent } & Answers) {
  const { club } = useMe()
  const { busy, run } = useAction()
  const [file, setFile] = useState<{ name: string; blob: Blob } | null>(null)
  const make = () => run(async () => {
    const { buildRsvpPdf } = await import('../lib/rsvpPdf')
    const bytes = await buildRsvpPdf({ event: e, club: club!.name, yes, no, open })
    const made = { name: `Teilnehmerliste_${e.event_date.replaceAll('-', '_')}.pdf`, blob: new Blob([bytes as BlobPart], { type: 'application/pdf' }) }
    setFile(made)
    if (!canShare(made.name, made.blob)) await saveFile(made.name, made.blob)
  })
  const groups = [
    { key: 'ja', label: 'Zugesagt', names: yes, icon: LuCheck, look: 'bg-leaf-soft text-leaf' },
    { key: 'nein', label: 'Abgesagt', names: no, icon: LuX, look: 'bg-alarm-soft text-alarm' },
    { key: 'offen', label: 'Offen', names: open, icon: LuCircleHelp, look: 'bg-honey-100 text-honey-700' },
  ]
  return (
    <Card>
      <div className="flex items-start justify-between gap-2">
        <p className="font-bold text-honey-700">{fmtDate(e.event_date)}{e.event_time && `, ${e.event_time.slice(0, 5)} Uhr`}</p>
        {e.event_date < isoDay() && <Badge tone="grey">Vorbei</Badge>}
      </div>
      <h3 className="text-xl font-extrabold [overflow-wrap:anywhere]">{e.title}</h3>
      {e.location && <p className="flex items-center gap-1.5 text-ink-soft"><LuMapPin className="size-4 shrink-0" aria-label="Ort" /> {e.location}</p>}
      <dl className="mt-3 grid grid-cols-3 gap-2">
        {groups.map(({ key, label, names, icon: Icon, look }) => (
          <div key={key} className={cx('flex flex-col-reverse items-center rounded-xl px-1 py-2', look)}>
            <dt className="flex items-center gap-1 text-sm font-bold"><Icon className="size-4 shrink-0" aria-hidden /> {label}</dt><dd className="text-2xl font-black leading-tight">{names.length}</dd>
          </div>
        ))}
      </dl>
      <details className="group mt-2">
        <summary className="flex min-h-12 list-none items-center gap-2 font-bold [&::-webkit-details-marker]:hidden">Namen ansehen <LuChevronDown className="size-5 text-ink-soft group-open:rotate-180" aria-hidden /></summary>
        <div className="grid gap-4 pt-1 sm:grid-cols-3">
          {groups.map(({ key, label, names }) => (
            <div key={key}>
              <h4 className="font-extrabold">{label} ({names.length})</h4>
              {names.length ? <ul>{names.map((n, i) => <li key={i} className="border-b border-honey-200 py-1.5 [overflow-wrap:anywhere]">{n}</li>)}</ul> : <p className="text-ink-soft">Niemand</p>}
            </div>
          ))}
        </div>
      </details>
      <Button variant="soft" className="mt-2" busy={busy} onClick={make}><LuFileText className="size-5" /> Teilnehmerliste als PDF</Button>
      {file && canShare(file.name, file.blob) && <div className="mt-2 flex flex-wrap gap-2"><Button onClick={() => run(() => shareFile(file.name, file.blob))}><LuShare2 className="size-5" /> PDF teilen</Button><Button variant="soft" onClick={() => run(async () => saveFile(file.name, file.blob))}><LuDownload className="size-5" /> PDF speichern</Button></div>}
    </Card>
  )
}
