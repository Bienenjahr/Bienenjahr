import { useEffect, useState } from 'react'
import type { ChangeEvent } from 'react'
import { LuBan, LuMailPlus, LuPencil, LuTrash2 } from 'react-icons/lu'
import { useMe } from '../lib/auth'
import { callFunction, q, useLoad } from '../lib/data'
import { sortColonies } from '../lib/colonies'
import { fmtDate } from '../lib/format'
import { Link, navigate } from '../lib/router'
import { supabase } from '../lib/supabase'
import { colonyLimit, roleKey, roleName, roleOptions, splitRole, STATES } from '../lib/types'
import type { Club, Colony, Profile, Role } from '../lib/types'
import { AdminTag, Avatar, Badge, Button, Card, confirmAction, Empty, FormModal, Loaded, SearchField, Select, Tabs, TextField, toast, useAction, useForm } from '../components/ui'
import { Page } from '../components/Layout'
import { Clubs, memberClub } from './Clubs'
import { LegalAdmin } from './Legal'
import { Messages } from './Messages'
import { ColonyCard } from './Colonies'
import { SystemState } from './SystemState'

type Member = Profile & { role: Role; club_id: string | null }
const STATUS = { active: 'Aktiv', blocked: 'Gesperrt' }

/** Lädt seitenweise, weil Supabase höchstens 1000 Zeilen pro Abfrage liefert */
async function loadMembers(): Promise<Member[]> {
  const all = async <T,>(table: string, order: string) => {
    const rows: T[] = []
    for (let from = 0; ; from += 1000) {
      const page = await q<T[]>(supabase.from(table).select('*').order(order).range(from, from + 999))
      rows.push(...page)
      if (page.length < 1000) return rows
    }
  }
  const [profiles, roles] = await Promise.all([all<Profile>('profiles', 'id'), all<{ user_id: string; role: Role; club_id: string | null }>('user_roles', 'user_id')])
  const map = new Map(roles.map((r) => [r.user_id, r]))
  return profiles.map((p) => ({ ...p, role: map.get(p.id)?.role ?? 'standard' as Role, club_id: map.get(p.id)?.club_id ?? null })).sort((a, b) => (a.full_name || a.email).localeCompare(b.full_name || b.email, 'de'))
}

interface AccessRequest { id: string; user_id: string; kind: 'pay' | 'pay2' | 'club' | 'unlimited'; club_id: string | null; created_at: string }

/** Alle Rollenwechsel laufen über diese Funktion, die Datenbank prüft dort die Berechtigung */
const setRole = (user: string, role: string, club: string | null = null) => q(supabase.rpc('set_member_role', { _user: user, _role: role, _club: club }))

function Requests({ members, onChanged }: { members: Member[]; onChanged: () => void }) {
  const state = useLoad(() => q<AccessRequest[]>(supabase.from('access_requests').select('*').order('created_at').limit(100)), [members])
  const { clubs } = useMe()
  const { busy, run } = useAction()
  const clubName = (id: string | null) => clubs.find((c) => c.id === id)?.name ?? 'Verein'
  const nameOf = (r: AccessRequest) => { const m = members.find((x) => x.id === r.user_id); return m?.full_name || m?.email || 'Mitglied' }
  const wish = (r: AccessRequest) => (r.kind === 'club' ? `Zugang zu ${clubName(r.club_id)}` : `die Stufe ${{ pay: 'Imker', pay2: 'Imker Plus', unlimited: 'Unlimited' }[r.kind]}`)
  const approve = (r: AccessRequest) => run(async () => {
    await setRole(r.user_id, r.kind, r.club_id)
    toast(`${nameOf(r)} hat jetzt ${wish(r)}`)
    callFunction('notify', { type: 'access_granted', id: r.user_id, kind: r.kind }).catch(() => undefined)
    onChanged()
  })
  const decline = async (r: AccessRequest) => {
    if (!(await confirmAction('Anfrage ablehnen?', `Die Anfrage von ${nameOf(r)} wird entfernt. Eine neue Anfrage ist jederzeit möglich.`, 'Ablehnen'))) return
    if (await run(() => q(supabase.from('access_requests').delete().eq('id', r.id)))) { toast('Anfrage abgelehnt'); state.reload() }
  }
  if (!state.data?.length) return null
  return (
    <Card>
      <h2 className="text-xl font-extrabold">Offene Anfragen</h2>
      <ul>
        {state.data.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-honey-200 py-3 last:border-0">
            <p className="min-w-0 flex-1 basis-52 [overflow-wrap:anywhere]"><b>{nameOf(r)}</b> möchte {wish(r)}<br /><span className="text-sm text-ink-soft">{fmtDate(r.created_at)}</span></p>
            <div className="flex gap-2">
              <Button disabled={busy} onClick={() => approve(r)}>Freischalten</Button>
              <Button variant="ghost" disabled={busy} onClick={() => decline(r)}>Ablehnen</Button>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  )
}

/** Admins vergeben nur die beiden Rollen des eigenen Vereins. Verbindlich ist die Regel in der Datenbank. */
const rolesFor = (isGlobal: boolean, clubs: Club[], club: Club | null): Record<string, string> => {
  if (isGlobal) return roleOptions(clubs)
  return club ? { [`club:${club.id}`]: club.short, [`admin:${club.id}`]: `Admin ${club.short}` } : {}
}

function RoleSelect({ member, onChanged }: { member: Member; onChanged: () => void }) {
  const { me, isGlobal, clubs, club, refresh } = useMe()
  const { busy, run } = useAction()
  const [editing, setEditing] = useState(false)
  const name = member.full_name || member.email
  const own = member.id === me.id
  const label = roleName(member.role, member.club_id, clubs)
  if (isGlobal) {
    return (
      <>
        <button type="button" onClick={() => setEditing(true)} aria-label={`Rolle von ${name}: ${label}, ändern`}
          className="flex min-h-12 w-full items-center justify-between gap-2 rounded-xl border-2 border-honey-200 bg-white px-3 text-left font-bold hover:border-honey-500">
          {label} <LuPencil className="size-4 shrink-0 text-ink-soft" aria-hidden />
        </button>
        {editing && <RoleForm member={member} onClose={() => setEditing(false)} onSaved={async () => { if (own) await refresh(); onChanged() }} />}
      </>
    )
  }
  if (member.role === 'global_admin') return <Badge>Global Admin</Badge>
  const change = async (role: Role) => {
    if (own && role !== 'admin' && !(await confirmAction('Eigene Rolle abgeben?', 'Du verlierst sofort den Zugriff auf die Verwaltung.', 'Rolle abgeben'))) return
    if (!own && role === 'standard' && !(await confirmAction('Aus dem Verein entfernen?', `${name} verliert den Zugang zum Vereinsbereich. Konto und Völker bleiben erhalten.`, 'Entfernen'))) return
    // Ob noch ein weiterer Admin existiert, prüft die Datenbank.
    if (!(await run(() => setRole(member.id, role)))) return
    toast(role === 'standard' ? `${name} ist nicht mehr im Verein` : `${name} hat jetzt die Rolle ${roleName(role, club?.id ?? null, clubs)}`)
    if (own) { await refresh(); navigate('/', true) } else onChanged()
  }
  return (
    <select aria-label={`Rolle von ${name}`} value={roleKey(member.role, member.club_id)} disabled={busy}
      onChange={(e: ChangeEvent<HTMLSelectElement>) => change(splitRole(e.target.value).role)}
      className="min-h-12 w-full rounded-xl border-2 border-honey-200 bg-white px-2 text-base font-bold">
      {Object.entries({ ...rolesFor(false, clubs, club), standard: 'Aus Verein entfernen' }).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  )
}

/** Global Admins vergeben jede Rolle. Die Vereinsrollen tragen das Kürzel ihres Vereins. */
function RoleForm({ member, onClose, onSaved }: { member: Member; onClose: () => void; onSaved: () => Promise<void> }) {
  const { clubs } = useMe()
  const { f, set } = useForm({ key: roleKey(member.role, member.club_id), extra: member.club_id ?? '' })
  const { role, club } = splitRole(f.key)
  const optional = role === 'global_admin'
  const limit = colonyLimit(role)
  return (
    <FormModal title={member.full_name || member.email} onClose={onClose} onSave={async () => {
      await setRole(member.id, role, optional ? f.extra || null : club)
      toast('Rolle gespeichert')
      await onSaved()
    }}>
      <Select label="Rolle" options={roleOptions(clubs)} value={f.key} onChange={set('key')} />
      {optional && <Select label="Zusätzlich im Verein" options={Object.fromEntries(clubs.map((c) => [c.id, `${c.short}: ${c.name}`]))} empty="In keinem Verein" value={f.extra} onChange={set('extra')} />}
      <p className="text-ink-soft">
        {club && <><b>{clubs.find((c) => c.id === club)?.name}</b>. </>}{limit === null ? 'Unbegrenzt viele Völker.' : `Bis zu ${limit} Völker.`}
        {role === 'global_admin' && ' Alle Rechte in allen Vereinen. Mitteilungen kommen nur aus dem gewählten Verein.'}
        {club && ' Ein Konto gehört immer nur zu einem Verein.'}
      </p>
    </FormModal>
  )
}

export function Admin({ tab }: { tab: 'mitglieder' | 'nachrichten' | 'rechtliches' | 'vereine' | 'zustand' }) {
  const { isGlobal, clubs, club } = useMe()
  const state = useLoad(loadMembers, [clubs])
  const { f, set } = useForm({ search: '', role: '', status: '', land: '', club: '' })
  useEffect(() => { if (tab === 'mitglieder' && memberClub.current) { set('club')(memberClub.current); memberClub.current = '' } }, [tab]) // eslint-disable-line react-hooks/exhaustive-deps
  const [invite, setInvite] = useState(false)
  const tabs = <Tabs label="Bereich" tabs={{ mitglieder: 'Mitglieder', ...(club ? { nachrichten: 'Nachrichten' } : {}), ...(isGlobal ? { vereine: 'Vereine', rechtliches: 'Rechtliches', zustand: 'Zustand' } : {}) } as Record<typeof tab, string>} value={tab} onChange={(t) => navigate(t === 'mitglieder' ? '/verwaltung' : `/verwaltung/${t}`)} />
  if (tab === 'rechtliches') return <Page title="Verwaltung">{tabs}<LegalAdmin /></Page>
  if (tab === 'zustand') return <Page title="Verwaltung">{tabs}<SystemState /></Page>
  if (tab === 'vereine') return <Page title="Verwaltung">{tabs}<Clubs /></Page>
  if (tab === 'nachrichten' && club) return <Page title="Verwaltung">{tabs}<Messages /></Page>
  return (
    <Page title="Verwaltung" action={<Button onClick={() => setInvite(true)}><LuMailPlus className="size-5" /> Einladen</Button>}>
      {tabs}
      {state.data && <Requests members={state.data} onChanged={state.reload} />}
      <SearchField label="Name, E-Mail oder Mitgliedsnummer" value={f.search} onChange={set('search')} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {isGlobal && <div className="col-span-2 sm:col-span-3"><Select label="Verein" options={{ ...Object.fromEntries(clubs.map((c) => [c.id, `${c.short}: ${c.name}`])), keiner: 'Ohne Verein' }} empty="Alle" value={f.club} onChange={set('club')} /></div>}
        <Select label="Rolle" options={rolesFor(isGlobal, clubs, club)} empty="Alle" value={f.role} onChange={set('role')} />
        <Select label="Status" options={STATUS} empty="Alle" value={f.status} onChange={set('status')} />
        <div className="col-span-2 sm:col-span-1"><Select label="Bundesland" options={STATES} empty="Alle" value={f.land} onChange={set('land')} /></div>
      </div>
      <Loaded state={state} text="Mitglieder werden geladen …">
        {(all) => {
          const term = f.search.trim().toLowerCase()
          const list = all.filter((m) => (isGlobal || m.club_id === club?.id) && (!f.club || (f.club === 'keiner' ? !m.club_id : m.club_id === f.club)) && (!f.role || roleKey(m.role, m.club_id) === f.role) && (!f.status || m.status === f.status) && (!f.land || m.federal_state === f.land)
            && `${m.full_name} ${m.email} ${m.membership_number ?? ''}`.toLowerCase().includes(term))
          if (!list.length) return <Empty title="Niemand gefunden" text="Kein Mitglied passt zu Suche und Filter." />
          return (
            <Card>
              <p className="pb-2 font-bold">{list.length === 1 ? 'Ein Mitglied' : `${list.length} Mitglieder`}</p>
              <table className="w-full border-collapse text-left max-md:block">
                <thead className="max-md:sr-only"><tr className="text-sm text-ink-soft [&_th]:py-3 [&_th]:pr-4"><th>Name</th><th>Bundesland</th><th>Mitgliedsnr.</th><th>Rolle</th><th>Status</th></tr></thead>
                <tbody className="max-md:block">
                  {list.map((m) => (
                    <tr key={m.id} className="border-t border-honey-200 max-md:grid max-md:grid-cols-[minmax(0,1fr)_9.5rem] max-md:items-center max-md:gap-x-3 max-md:py-4 md:[&_td]:py-2 md:[&_td]:pr-4">
                      <td className="min-w-0">
                        <AdminTag role={m.role} />
                        <Link to={`/verwaltung/${m.id}`} className="block py-1 font-extrabold underline decoration-honey-500 decoration-2 underline-offset-4 [overflow-wrap:anywhere]">{m.full_name || 'Ohne Namen'}</Link>
                        <span className="text-sm text-ink-soft [overflow-wrap:anywhere]">{m.email}</span>
                        {isGlobal && <span className="block text-sm font-bold [overflow-wrap:anywhere]">{clubs.find((c) => c.id === m.club_id)?.name ?? 'Ohne Verein'}</span>}
                      </td>
                      <td className="max-md:col-start-1 max-md:row-start-2 max-md:text-sm">{m.federal_state ?? <span className="text-ink-soft">Kein Bundesland</span>}</td>
                      <td className="max-md:col-start-1 max-md:row-start-3 max-md:text-sm">{m.membership_number ? <><span className="md:hidden">Nr. </span>{m.membership_number}</> : <span className="text-ink-soft">Keine Nummer</span>}</td>
                      <td className="max-md:col-start-2 max-md:row-start-1"><RoleSelect member={m} onChanged={state.reload} /></td>
                      <td className="max-md:col-start-2 max-md:row-span-2 max-md:row-start-2 max-md:pt-2 max-md:text-right"><Badge tone={m.status === 'active' ? 'green' : 'red'}>{STATUS[m.status]}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )
        }}
      </Loaded>
      {invite && <InviteForm onClose={() => setInvite(false)} onSaved={state.reload} />}
    </Page>
  )
}

function InviteForm({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { isGlobal, clubs, club } = useMe()
  const { f, set } = useForm({ email: '', name: '', role: club ? `club:${club.id}` : 'standard' })
  const save = async () => {
    await callFunction('admin-members', { action: 'invite', email: f.email.trim(), full_name: f.name.trim(), role: splitRole(f.role).role, club_id: splitRole(f.role).club })
    toast(`Einladung an ${f.email.trim()} verschickt`)
    onSaved()
  }
  return (
    <FormModal title="Mitglied einladen" submit="Einladung senden" onSave={save} onClose={onClose}>
      <TextField label="E-Mail" type="email" required value={f.email} onChange={set('email')} />
      <TextField label="Name" maxLength={120} value={f.name} onChange={set('name')} />
      <Select label="Rolle" options={rolesFor(isGlobal, clubs, club)} value={f.role} onChange={set('role')} />
      <p className="text-ink-soft">Die Person bekommt einen Link, über den sie ihr Passwort festlegt.</p>
    </FormModal>
  )
}

export function MemberDetail({ id }: { id: string }) {
  const { me, isGlobal, clubs } = useMe()
  const { busy, run } = useAction()
  const state = useLoad(async () => {
    const [profile, role, count, colonies] = await Promise.all([
      q<Profile>(supabase.from('profiles').select('*').eq('id', id).single()),
      q<{ role: Role; club_id: string | null }>(supabase.from('user_roles').select('role, club_id').eq('user_id', id).single()),
      q<{ total: number; splits: number }>(supabase.rpc('colony_count', { _user: id })).catch(() => null),
      isGlobal ? q<Colony[]>(supabase.from('colony_overview').select('*').eq('owner_id', id).order('name')) : null, // Vereins-Admins sehen nur die Anzahl
    ])
    return { member: { ...profile, role: role.role, club_id: role.club_id }, count, colonies }
  }, [id, isGlobal])
  const toggleBlock = async (m: Member) => {
    const block = m.status === 'active'
    if (block && !(await confirmAction('Mitglied sperren?', `${m.full_name || m.email} verliert sofort den Zugriff. Die Daten bleiben erhalten.`, 'Sperren'))) return
    if (await run(() => callFunction('admin-members', { action: block ? 'block' : 'unblock', user_id: id }))) { toast(block ? 'Mitglied gesperrt' : 'Mitglied entsperrt'); state.reload() }
  }
  const remove = async (m: Member) => {
    if (!(await confirmAction('Mitglied löschen?', `Konto, Völker, Stockkarten, Bestand und Fotos von ${m.full_name || m.email} werden endgültig gelöscht. Fragen und Antworten bleiben ohne Namen stehen.`, 'Endgültig löschen'))) return
    if (await run(() => callFunction('admin-members', { action: 'delete', user_id: id }))) { toast('Mitglied gelöscht'); navigate('/verwaltung', true) }
  }
  return (
    <Page title={state.data?.member.full_name || 'Mitglied'} back={{ to: '/verwaltung', label: 'Verwaltung' }}>
      <Loaded state={state} text="Mitglied wird geladen …">
        {({ member: m, count, colonies }) => (
          <>
            <Card className="grid gap-4 sm:grid-cols-2">
              <div className="flex items-start gap-4">
                <Avatar path={m.avatar_path} name={m.full_name} role={m.role} />
                <div className="min-w-0 [overflow-wrap:anywhere]">
                  <Badge tone={m.status === 'active' ? 'green' : 'red'}>{STATUS[m.status]}</Badge>
                  <p className="mt-1">{m.email}</p>
                  <p>{clubs.find((c) => c.id === m.club_id)?.name ?? 'Ohne Verein'}</p>
                  <p>{m.federal_state ?? 'Kein Bundesland angegeben'}</p>
                  <p>Mitgliedsnummer: {m.membership_number ?? 'keine'}</p>
                  <p>Veterinäramt-Nr.: {m.vet_office_number ?? 'keine'}</p>
                  <p>Dabei seit {fmtDate(m.created_at)}</p>
                  {count && <p className="mt-1 font-bold">{count.total === 1 ? '1 Volk' : `${count.total} Völker`}, davon {count.splits} Ableger</p>}
                </div>
              </div>
              <div className="grid content-start gap-3">
                <div><p className="mb-1 font-bold">Rolle</p><RoleSelect member={m} onChanged={state.reload} /></div>
                {m.id !== me.id && (isGlobal || m.role !== 'global_admin') && (
                  <div className="flex flex-wrap gap-2">
                    <Button variant="soft" busy={busy} onClick={() => toggleBlock(m)}><LuBan className="size-5" /> {m.status === 'active' ? 'Sperren' : 'Entsperren'}</Button>
                    <Button variant="ghost" className="text-alarm!" disabled={busy} onClick={() => remove(m)}><LuTrash2 className="size-5" /> Löschen</Button>
                  </div>
                )}
              </div>
            </Card>
            {colonies && <h2 className="text-2xl font-extrabold">Völker</h2>}
            {colonies && (colonies.length ? <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,18.5rem),1fr))] gap-3">{sortColonies(colonies).map((c) => <ColonyCard key={c.id} colony={c} />)}</div>
              : <p className="text-ink-soft">Dieses Mitglied hat noch keine Völker angelegt.</p>)}
          </>
        )}
      </Loaded>
    </Page>
  )
}
