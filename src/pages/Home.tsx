import { useState } from 'react'
import { LuCalendarDays, LuPencil, LuShoppingBasket, LuSiren, LuUsers, LuVote } from 'react-icons/lu'
import { useMe } from '../lib/auth'
import { q, useLoad } from '../lib/data'
import { fmtDate, fmtDateTime, isoDay } from '../lib/format'
import { loadColonies } from '../lib/colonies'
import { cached, useOnSynced } from '../lib/offline'
import { clubTab } from '../lib/clubTab'
import { Link, navigate } from '../lib/router'
import { supabase } from '../lib/supabase'
import type { ClubEvent, Colony, FeedOrder, News, SwarmReport } from '../lib/types'
import { Button, Card, Empty, Loaded } from '../components/ui'
import { NewsBody } from '../components/NewsBody'
import { Poll } from '../components/Poll'
import { openPolls } from '../lib/polls'
import { Bell, Page } from '../components/Layout'
import { PendingShares } from './Shares'
import { DueReminders } from './Reminders'
import { FirstSteps } from './FirstSteps'
import { AdminTasks, Attention, SummaryRow } from './StartCards'

export function Home() {
  const { me, isClub, isAdmin, canAdmin } = useMe()
  const colonies = useLoad(async () => (await loadColonies(me.id)).filter((c: Colony) => c.status === 'active'), [me.id])
  useOnSynced(colonies.reload)
  return (
    <Page logo title={me.full_name ? `Hallo ${me.full_name.split(' ')[0]}` : 'Willkommen'} action={<Bell />}>
      {colonies.data && <FirstSteps colonies={colonies.data.length} />}
      {canAdmin && <AdminTasks />}
      {colonies.data && <Attention colonies={colonies.data} />}
      {isClub && <ClubSummary />}
      {isAdmin && <AdminSummary />}
      <PendingShares />
      <DueReminders />
      <h2 className="text-2xl font-extrabold">Deine Völker</h2>
      <Loaded state={colonies} text="Deine Völker werden geladen …">
        {(list) => list.length ? (
          <ColonyNumbers list={list} />
        ) : (
          <Empty title="Noch summt hier nichts" text="Lege dein erstes Volk an und führe die Stockkarte direkt am Bienenstand.">
            <Button onClick={() => navigate('/voelker')}>Zu den Völkern</Button>
          </Empty>
        )}
      </Loaded>

      {isClub && <NewsFeed />}
    </Page>
  )
}

/** Völker auf einen Blick, nur in Zahlen. Einzelheiten stehen unter „Völker“. */
function ColonyNumbers({ list }: { list: Colony[] }) {
  const sum = (key: 'boxes' | 'honey_supers') => list.reduce((n, c) => n + c[key], 0)
  const splits = list.filter((c) => c.is_split).length
  const numbers: [number, string][] = [
    [list.length, list.length === 1 ? 'Volk' : 'Völker'], [splits, 'davon Ableger'], [sum('boxes'), 'Zargen'], [sum('honey_supers'), 'Honigräume'],
  ]
  return (
    <Link to="/voelker" className="block rounded-2xl bg-white p-4 ring-1 ring-honey-200 hover:ring-2 hover:ring-honey-500">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
        {numbers.map(([n, label]) => (
          <div key={label} className="flex flex-col-reverse"><dt className="text-ink-soft">{label}</dt><dd className="text-3xl font-black leading-tight">{n}</dd></div>
        ))}
      </dl>
    </Link>
  )
}

/** Kompakter Überblick, nur für Vereinsmitglieder. Standard-Mitglieder laden diese Daten gar nicht erst. */
function ClubSummary() {
  const { club } = useMe()
  const state = useLoad(() => cached(`clubSummary/${club!.id}`, async () => {
    const [events, orders, swarms, polls] = await Promise.all([
      q<ClubEvent[]>(supabase.from('events').select('*').eq('club_id', club!.id).gte('event_date', isoDay()).order('event_date').order('event_time').limit(2)),
      q<FeedOrder[]>(supabase.from('feed_orders').select('*').eq('club_id', club!.id).eq('status', 'open').gte('deadline', new Date().toISOString()).order('deadline').limit(3)),
      q<SwarmReport[]>(supabase.from('swarm_reports').select('*').eq('club_id', club!.id).is('taken_at', null).order('created_at', { ascending: false }).limit(3)),
      openPolls(club!.id),
    ])
    return { events, orders, swarms, polls }
  }), [club!.id])
  return (
    <section className="grid gap-3">
      <h2 className="text-2xl font-extrabold">{club!.name}</h2>
      <Loaded state={state} text="Vereinstermine werden geladen …">
        {({ events, orders, swarms, polls = [] }) => (
          <Card className="py-1!">
            {swarms.map((s) => (
              <SummaryRow key={s.id} to="/verein/schwarm" icon={<LuSiren className="size-6 text-alarm" />} title="Schwarm gemeldet" text={s.location} />
            ))}
            {polls.map((n) => (
              <SummaryRow key={n.id} to={`/nachricht/${n.id}`} icon={<LuVote className="size-6" />} title={n.title} text={`Abstimmung${n.poll?.ends_on ? ` bis ${fmtDate(n.poll.ends_on)}` : ''}, deine Stimme fehlt noch`} />
            ))}
            {events.map((e) => (
              <SummaryRow key={e.id} to="/verein" onOpen={() => { clubTab.current = 'termine' }} icon={<LuCalendarDays className="size-6" />} title={e.title}
                text={[fmtDate(e.event_date) + (e.event_time ? `, ${e.event_time.slice(0, 5)} Uhr` : ''), e.location].filter(Boolean).join(', ')} />
            ))}
            {orders.map((o) => (
              <SummaryRow key={o.id} to={`/verein/bestellung/${o.id}`} onOpen={() => { clubTab.current = 'bestellungen' }} icon={<LuShoppingBasket className="size-6" />}
                title={o.title} text={`Bestellen bis ${fmtDateTime(o.deadline)}`} />
            ))}
            {!events.length && !orders.length && !swarms.length && !polls.length && <p className="py-4 text-ink-soft">Gerade steht kein Termin und keine Bestellung an.</p>}
          </Card>
        )}
      </Loaded>
    </section>
  )
}

function AdminSummary() {
  const { isGlobal, club } = useMe()
  const state = useLoad(() => q<{ role: string; club_id: string | null }[]>(supabase.from('user_roles').select('role, club_id').limit(1000)), [])
  if (!state.data) return null
  const all = state.data.length, standard = state.data.filter((r) => !r.club_id && r.role !== 'global_admin').length
  return (
    <Card className="py-1!">
      <SummaryRow to="/verwaltung" icon={<LuUsers className="size-6" />} title="Mitglieder verwalten"
        text={isGlobal ? `${all >= 1000 ? 'Über 1000' : all} Konten, davon ${standard || 'keins'} ohne Verein` : `${all} im ${club?.name ?? 'Verein'}`} />
    </Card>
  )
}

function NewsFeed() {
  const { clubAdmin, club } = useMe()
  const [limit, setLimit] = useState(5)
  const news = useLoad(() => cached(`news/${club!.id}/${limit}`, () => q<News[]>(supabase.from('news').select('*').eq('club_id', club!.id).or(`valid_until.is.null,valid_until.gte.${isoDay()}`).order('created_at', { ascending: false }).limit(limit + 1))), [limit, club!.id])
  return (
    <>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-extrabold">Nachrichten aus dem Verein</h2>
        {clubAdmin && <Button variant="soft" onClick={() => navigate('/verein/nachrichten')}><LuPencil className="size-5" /> Nachricht schreiben</Button>}
      </div>
      <Loaded state={news} text="Nachrichten werden geladen …">
        {(all) => {
          // Auch die ohne Empfang gespeicherte Fassung zeigt nichts Abgelaufenes
          const list = all.filter((n) => !n.valid_until || n.valid_until >= isoDay())
          return list.length ? (
          <div className="grid gap-3">
            {list.slice(0, limit).map((n) => (
              <Card key={n.id}>
                <h3 className="text-xl font-extrabold [overflow-wrap:anywhere]">{n.title}</h3>
                <time className="text-sm text-ink-soft">{fmtDate(n.created_at)}</time>
                <NewsBody item={n} />
                {n.poll && <Poll item={n} />}
              </Card>
            ))}
            {list.length > limit && <Button variant="soft" onClick={() => setLimit(limit + 10)}>Ältere anzeigen</Button>}
          </div>
        ) : <Empty title="Noch keine Nachrichten" text={clubAdmin ? 'Schreibe die erste Nachricht an deinen Verein.' : 'Sobald es etwas Neues aus dem Verein gibt, liest du es hier.'} /> }}
      </Loaded>
    </>
  )
}
