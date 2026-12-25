import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { LuBookOpenCheck, LuChevronRight, LuFlag, LuLink, LuScale, LuShoppingBasket, LuTriangleAlert, LuUserPlus } from 'react-icons/lu'
import { openReports } from '../lib/ads'
import { useMe } from '../lib/auth'
import { CHECK_DAYS, hints, loadTreated } from '../lib/attention'
import { clubTab } from '../lib/clubTab'
import { q, useLoad } from '../lib/data'
import { openDrafts } from '../lib/glossary'
import { openBlanks } from '../lib/legal'
import { useSync } from '../lib/offline'
import { REFRESH } from '../lib/push'
import { Link } from '../lib/router'
import { supabase } from '../lib/supabase'
import type { Colony } from '../lib/types'
import { loadCardMites } from '../lib/varroa'
import { Badge, Button, Card } from '../components/ui'
import { loadSystemState } from './SystemState'

/** Zeile in den Karten der Startseite */
export function SummaryRow({ to, icon, title, text, onOpen }: { to: string; icon: ReactNode; title: string; text: ReactNode; onOpen?: () => void }) {
  return (
    <div onClickCapture={onOpen} className="border-b border-honey-200 last:border-0">
      <Link to={to} className="flex min-h-16 items-center gap-3 rounded-xl py-2 hover:bg-honey-50">
        <span className="text-honey-500" aria-hidden>{icon}</span>
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]"><span className="block text-lg font-extrabold leading-snug">{title}</span><span className="text-ink-soft">{text}</span></span>
        <LuChevronRight className="size-5 shrink-0 text-ink-soft" aria-hidden />
      </Link>
    </div>
  )
}

/** Völker, um die man sich kümmern sollte. Ist alles in Ordnung, erscheint die Karte nicht. */
export function Attention({ colonies }: { colonies: Colony[] }) {
  const { me } = useMe()
  const [all, setAll] = useState(false)
  const ids = colonies.map((c) => c.id)
  const state = useLoad(async () => {
    const [mites, treated] = await Promise.all([loadCardMites(me.id, ids), loadTreated(me.id, ids)])
    return { mites, treated }
  }, [me.id, ids.join()])
  const { ops } = useSync()
  if (!state.data && !state.error) return null
  // Durchsichten, die noch auf Empfang warten, zählen schon mit
  const waiting = ops.flatMap((o) => (o.kind === 'inspections' && !o.error ? o.rows : []))
  const every = colonies.flatMap((c) => {
    const inspected = [c.last_inspection_on, ...waiting.filter((r) => r.colony_id === c.id).map((r) => String(r.inspected_on))].filter(Boolean).sort().pop() ?? null
    const found = hints({ ...c, last_inspection_on: inspected }, state.data?.mites[c.id], state.data?.treated[c.id])
    return found.length ? [{ c, found }] : []
  }).sort((a, b) => b.found.filter((h) => h.urgent).length - a.found.filter((h) => h.urgent).length || b.found.length - a.found.length || a.c.name.localeCompare(b.c.name, 'de', { numeric: true }))
  if (!every.length) return null
  // Fehlt mehreren Völkern nur die Durchsicht, etwa im Frühjahr, genügt dafür eine gemeinsame Zeile
  const visitOnly = every.filter(({ found }) => found.every((h) => h.visit)), group = visitOnly.length > 3
  const list = group ? every.filter((x) => !visitOnly.includes(x)) : every
  return (
    <section className="grid gap-3">
      <h2 className="text-2xl font-extrabold">Braucht Aufmerksamkeit</h2>
      <Card className="py-1!">
        <ul>
          {(all ? list : list.slice(0, 4)).map(({ c, found }) => (
            <li key={c.id} className="border-b border-honey-200 last:border-0">
              <Link to={`/voelker/${c.id}`} className="flex min-h-16 items-center gap-3 rounded-xl py-2.5 hover:bg-honey-50">
                <span className="min-w-0 flex-1">
                  <b className="block text-lg font-extrabold leading-snug [overflow-wrap:anywhere]">{c.name}</b>
                  <span className="mt-1 flex flex-wrap gap-1.5">{found.map((h) => <Badge key={h.text} tone={h.urgent ? 'alarm' : 'hive'}>{h.text}</Badge>)}</span>
                </span>
                <LuChevronRight className="size-5 shrink-0 text-ink-soft" aria-hidden />
              </Link>
            </li>
          ))}
          {group && (
            <li>
              <Link to="/voelker" className="flex min-h-16 items-center gap-3 rounded-xl py-2.5 hover:bg-honey-50">
                <span className="min-w-0 flex-1"><b className="block text-lg font-extrabold leading-snug">{visitOnly.length === colonies.length ? `Alle ${visitOnly.length} Völker` : `${visitOnly.length}${list.length ? ' weitere' : ''} Völker`} ansehen</b><span className="text-ink-soft">Seit über {CHECK_DAYS / 7} Wochen keine Durchsicht eingetragen</span></span>
                <LuChevronRight className="size-5 shrink-0 text-ink-soft" aria-hidden />
              </Link>
            </li>
          )}
        </ul>
        {list.length > 4 && <Button variant="ghost" full onClick={() => setAll(!all)}>{all ? 'Weniger anzeigen' : `Alle ${list.length} Völker anzeigen`}</Button>}
      </Card>
    </section>
  )
}

interface Role { user_id: string; role: string; club_id: string | null }
const count = (n: number, one: string, many: string) => (n === 1 ? one : `${n} ${many}`)

/** Alles, was auf einen Admin wartet, an einer Stelle und ohne eingeschalteten Admin-Modus. Ist nichts offen, erscheint die Karte nicht. */
export function AdminTasks() {
  const { me, role, club, clubAdmin, setAdminMode } = useMe()
  const isGlobal = role === 'global_admin'
  const state = useLoad(async () => {
    const [requests, drafts, roles, links, orders, reports, health, legal] = await Promise.all([
      q<{ club_id: string | null; user_id: string }[]>(supabase.from('access_requests').select('user_id, club_id').limit(200)),
      openDrafts(),
      isGlobal ? q<Role[]>(supabase.from('user_roles').select('user_id, role, club_id').limit(1000)) : [],
      clubAdmin ? q<unknown[]>(supabase.from('club_links').select('id').eq('club_id', club!.id).eq('status', 'pending').limit(100)) : [],
      clubAdmin ? q<{ id: string; title: string }[]>(supabase.from('feed_orders').select('id, title').eq('club_id', club!.id).eq('status', 'open').lt('deadline', new Date().toISOString()).limit(20)) : [],
      openReports().catch(() => []),
      isGlobal ? loadSystemState().then((s) => s.problems) : [],
      isGlobal ? q<{ body: string }[]>(supabase.from('legal_pages').select('body')) : [],
    ])
    // Was ein anderer Vereins-Admin erledigt, steht beim Global Admin nicht als Aufgabe
    const elsewhere = (clubId: string | null | undefined) => isGlobal && Boolean(clubId) && clubId !== club?.id && roles.some((r) => r.role === 'admin' && r.club_id === clubId)
    const clubOf = (user: string) => roles.find((r) => r.user_id === user)?.club_id
    return {
      requests: requests.filter((r) => r.user_id !== me.id && !elsewhere(r.club_id)).length,
      drafts: drafts.filter((d) => d.status === 'pending' && (d.author_id === me.id || !(isGlobal && clubOf(d.author_id) && roles.some((r) => r.role === 'admin' && r.club_id === clubOf(d.author_id))))).length,
      reports: reports.filter((a) => a.owner_id !== me.id && !elsewhere(clubOf(a.owner_id))), links: links.length, orders, health, legalOpen: legal.some((l) => !l.body.trim() || openBlanks(l.body).length > 0),
    }
  }, [me.id, role, club?.id])
  const { reload } = state
  useEffect(() => { window.addEventListener(REFRESH, reload); return () => window.removeEventListener(REFRESH, reload) }, [reload])
  if (!state.data) return null
  const { requests, drafts, reports, links, orders, health, legalOpen } = state.data
  if (!requests && !drafts && !reports.length && !links && !orders.length && !health.length && !legalOpen) return null
  const manage = () => setAdminMode(true) // die Verwaltung öffnet sich nur im Admin-Modus
  return (
    <section className="grid gap-3">
      <h2 className="text-2xl font-extrabold">Zu erledigen als Admin</h2>
      <Card className="py-1!">
        {health.length > 0 && <SummaryRow to="/verwaltung/zustand" onOpen={manage} icon={<LuTriangleAlert className="size-6 text-alarm" />} title="Bitte die App prüfen" text={health.join(' ')} />}
        {requests > 0 && <SummaryRow to="/verwaltung" onOpen={manage} icon={<LuUserPlus className="size-6" />} title={count(requests, 'Eine Zugangsanfrage', 'Zugangsanfragen')} text="Freischalten oder ablehnen" />}
        {drafts > 0 && <SummaryRow to="/hilfe/glossar" icon={<LuBookOpenCheck className="size-6" />} title={count(drafts, 'Ein Glossarbeitrag', 'Glossarbeiträge')} text="Prüfen und freigeben" />}
        {reports.map((a) => <SummaryRow key={a.id} to={`/hilfe/anzeige/${a.id}`} icon={<LuFlag className="size-6 text-alarm" />} title={a.title} text="Diese Anzeige wurde gemeldet" />)}
        {links > 0 && <SummaryRow to="/verein/links" icon={<LuLink className="size-6" />} title={count(links, 'Ein Linkvorschlag', 'Linkvorschläge')} text="Prüfen und freigeben" />}
        {orders.map((o) => <SummaryRow key={o.id} to={`/verein/bestellung/${o.id}`} onOpen={() => { clubTab.current = 'bestellungen' }} icon={<LuShoppingBasket className="size-6" />} title={o.title} text="Die Bestellfrist ist abgelaufen. Mengen ansehen und schließen" />)}
        {legalOpen && <SummaryRow to="/verwaltung/rechtliches" onOpen={manage} icon={<LuScale className="size-6" />} title="Rechtliche Angaben fehlen" text="Impressum und Datenschutz vor dem Start ausfüllen" />}
      </Card>
    </section>
  )
}
