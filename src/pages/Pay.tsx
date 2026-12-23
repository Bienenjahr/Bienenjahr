import { useState } from 'react'
import { LuCheck, LuInfinity, LuUsers } from 'react-icons/lu'
import { useMe } from '../lib/auth'
import { callFunction, q, useLoad } from '../lib/data'
import { UserError } from '../lib/format'
import { Link } from '../lib/router'
import { supabase } from '../lib/supabase'
import { PRICES, roleName, TIERS } from '../lib/types'
import { Badge, Button, Card, cx, Loaded, Select, toast, useAction } from '../components/ui'
import { Page } from '../components/Layout'

const TEXT = {
  pay: { button: 'Imker anfragen', done: 'Anfrage für Imker ist gestellt' },
  pay2: { button: 'Imker Plus anfragen', done: 'Anfrage für Imker Plus ist gestellt' },
  unlimited: { button: 'Unlimited anfragen', done: 'Anfrage für Unlimited ist gestellt' },
  club: { button: 'Vereinszugang anfragen', done: 'Anfrage gestellt' },
}

/** Knopf, der eine Anfrage an die Admins schickt; zeigt danach den Stand an */
export function RequestButton({ kind, variant = 'primary' }: { kind: 'pay' | 'pay2' | 'club' | 'unlimited'; variant?: 'primary' | 'soft' }) {
  const { me, clubs } = useMe()
  const [clubId, setClubId] = useState('')
  const { busy, run } = useAction()
  const state = useLoad(() => q<{ id: string; club_id: string | null }[]>(supabase.from('access_requests').select('id, club_id').eq('user_id', me.id).eq('kind', kind)), [me.id, kind])
  const send = () => run(async () => {
    const club_id = kind === 'club' ? (clubs.length === 1 ? clubs[0].id : clubId) : null
    if (kind === 'club' && !club_id) throw new UserError('Bitte wähle zuerst deinen Verein aus.')
    const row = await q<{ id: string }>(supabase.from('access_requests').insert({ kind, club_id }).select('id').single())
    toast('Anfrage verschickt')
    callFunction('notify', { type: 'access_request', id: row.id }).catch(() => undefined) // die Anfrage steht auch so in der Verwaltung
    await state.reload()
  })
  if (state.data?.length) return <p className="flex min-h-12 items-center gap-2 font-bold text-leaf"><LuCheck className="size-5 shrink-0" aria-hidden /> {TEXT[kind].done}{kind === 'club' && `: ${clubs.find((c) => c.id === state.data?.[0].club_id)?.name ?? ''}`}</p>
  if (kind === 'club' && !clubs.length) return null
  return (
    <div className="grid gap-3">
      {kind === 'club' && clubs.length > 1 && <Select label="Dein Verein" options={Object.fromEntries(clubs.map((c) => [c.id, c.name]))} empty="Bitte wählen" value={clubId} onChange={setClubId} />}
      <Button full variant={variant} busy={busy} disabled={state.loading} onClick={send}>{TEXT[kind].button}</Button>
    </div>
  )
}

/** Verbrauchsanzeige: bei Standard immer, bei den höheren Grenzen erst, wenn es eng wird */
export function ColonyUsage({ active, always = false }: { active: number; always?: boolean }) {
  const { limit, canAdmin, isClub } = useMe()
  if (limit === null || (!always && limit > 5 && active < limit - 10)) return null
  const full = active >= limit
  return (
    <Card>
      <div className="flex items-center justify-between gap-3">
        <p className="font-extrabold">{active} von {limit} Völkern</p>
        {full && <Badge tone="red">Limit erreicht</Badge>}
      </div>
      <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-honey-100" aria-hidden>
        <div className="h-full rounded-full bg-honey-400" style={{ width: `${Math.min(100, (active / limit) * 100)}%` }} />
      </div>
      {(full || (!always && !canAdmin)) && (
        <p className="mt-2 text-ink-soft">
          {full && (TIERS ? 'Archiviere ein Volk oder wechsle die Stufe, um weitere anzulegen. ' : `Archiviere ein Volk${isClub ? '' : ' oder frag den Zugang zu deinem Verein an'}, um weitere anzulegen. `)}
          {!always && <Link to="/test" className="font-bold text-ink underline decoration-honey-500 decoration-2 underline-offset-4">{TIERS ? 'Stufen ansehen' : 'Mehr dazu'}</Link>}
        </p>
      )}
    </Card>
  )
}

type Level = keyof typeof PRICES
const PLANS: { key: Level; name: string; text: string; can: string[] }[] = [
  { key: 'standard', name: 'Standard', text: 'Für den Anfang und kleine Stände', can: ['Bis zu 5 Völker', 'Eine weitere Person füllt die Stockkarten mit aus'] },
  { key: 'pay', name: 'Imker', text: 'Für alle, die mehr Völker führen', can: ['Bis zu 30 Völker', 'Eine weitere Person füllt die Stockkarten mit aus'] },
  { key: 'pay2', name: 'Imker Plus', text: 'Für größere Imkereien', can: ['Bis zu 65 Völker', '2 weitere Personen füllen die Stockkarten mit aus'] },
  { key: 'unlimited', name: 'Unlimited', text: 'Für Berufsimker', can: ['Unbegrenzt viele Völker', 'Bis zu 5 weitere Personen füllen die Stockkarten mit aus'] },
]
const CLUB = ['Bis zu 60 Völker', 'Eine weitere Person füllt die Stockkarten mit aus', 'Termine mit Zu- und Absage', 'Nachrichten aus dem Verein', 'Sammelbestellungen', 'Schwarmmeldungen', 'Kontakte und Links deines Vereins']
const ALL = [
  'Stockkarte mit Durchsichten, Fotos und Ernten', 'Varroa-Verlauf als Graph, Bannwaben-Terminplan und Säurebehandlungen', 'Königin mit Umweiselungen, Ableger und Muttervolk',
  'Schnelleingabe für mehrere Völker', 'Private Standorte, Erinnerungen, Bestand und Einkaufsliste', 'Stockkarten und Bestandsbuch als PDF', 'Eintragen ohne Empfang', 'Fragen und Antworten in der Hilfe',
]
const Points = ({ list }: { list: string[] }) => (
  <ul className="mt-2 grid gap-1.5">{list.map((x) => <li key={x} className="flex gap-2"><LuCheck className="mt-0.5 size-5 shrink-0 text-leaf" aria-hidden /> <span>{x}</span></li>)}</ul>
)

export function Pay() {
  const { me, role, club, clubs, limit, isClub, canAdmin } = useMe()
  const state = useLoad(() => q<unknown[]>(supabase.from('colonies').select('id').eq('owner_id', me.id).eq('status', 'active')), [me.id])
  // Nur höhere Stufen lassen sich anfragen. Admins behalten ihre Rolle, sonst verlöre der Verein seine Verwaltung.
  const canAsk = (key: Level) => (key === 'pay' ? role === 'standard' : key === 'pay2' ? role === 'standard' || role === 'pay' : key === 'unlimited' && limit !== null && !canAdmin)
  return (
    <Page title={TIERS ? 'Stufen' : 'Zugang'}>
      <Loaded state={state}>
        {(colonies) => limit === null ? (
          <Card className="flex items-center gap-4">
            <LuInfinity className="size-12 shrink-0 text-honey-500" aria-hidden />
            <div><h2 className="text-xl font-extrabold">{TIERS ? 'Unlimited ist aktiv' : 'Ohne Obergrenze'}</h2><p>Du kannst unbegrenzt viele Völker verwalten. Gerade sind es {colonies.length}.</p></div>
          </Card>
        ) : <ColonyUsage always active={colonies.length} />}
      </Loaded>
      <Card>
        <h2 className="text-xl font-extrabold">{TIERS ? 'In jeder Stufe dabei' : 'Immer dabei'}</h2>
        <Points list={ALL} />
      </Card>
      <div className={cx('grid gap-3', TIERS && 'md:grid-cols-2')}>
        {PLANS.filter((p) => TIERS || p.key === 'standard').map((p) => (
          <Card key={p.key} className="flex flex-col">
            <div className="flex items-start justify-between gap-3">
              <div><h2 className="text-2xl font-black">{p.name}</h2><p className="text-ink-soft">{p.text}</p></div>
              {role === p.key && <Badge tone="green">{TIERS ? 'Deine Stufe' : 'Deine Rolle'}</Badge>}
            </div>
            {TIERS && <p className="mt-2 text-xl font-extrabold">{PRICES[p.key] ? <>{PRICES[p.key]} € <span className="text-base font-bold text-ink-soft">pro Monat</span></> : 'Kostenlos'}</p>}
            <Points list={p.can} />
            {canAsk(p.key) && <div className="mt-auto pt-4">{isClub && <p className="mb-2 font-bold">Mit dem Wechsel endet dein Zugang zum Verein.</p>}<RequestButton kind={p.key as Exclude<Level, 'standard'>} variant={p.key === 'pay' ? 'primary' : 'soft'} /></div>}
          </Card>
        ))}
      </div>
      {TIERS && <p className="text-ink-soft">Eine Anfrage ist unverbindlich und kostet nichts. Die Verwaltung der App meldet sich bei dir, bevor eine Stufe mit Preis beginnt.</p>}
      <Card>
        <div className="flex items-start gap-3">
          <LuUsers className="mt-1 size-7 shrink-0 text-honey-500" aria-hidden />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-start justify-between gap-2"><h2 className="text-2xl font-black">Verein</h2>{club && <Badge tone="green">Deine Rolle: {roleName(role, club.id, clubs)}</Badge>}</div>
            <p className="text-ink-soft">Für Mitglieder eines Vereins, der die App nutzt. Der Admin deines Vereins schaltet dich frei.</p>
            <Points list={CLUB} />
          </div>
        </div>
        {role === 'unlimited' ? <p className="mt-3 font-bold">Mit Unlimited ist kein Vereinszugang möglich.</p> : !isClub && <div className="mt-4"><RequestButton kind="club" variant="soft" /></div>}
      </Card>
    </Page>
  )
}
