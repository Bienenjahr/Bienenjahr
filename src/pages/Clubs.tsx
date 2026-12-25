import { useState } from 'react'
import { LuChevronDown, LuDoorOpen, LuMailPlus, LuPencil, LuPlus, LuTrash2, LuUsers } from 'react-icons/lu'
import { useMe } from '../lib/auth'
import { callFunction, q, removeImages, useLoad } from '../lib/data'
import { errorText, UserError } from '../lib/format'
import { navigate } from '../lib/router'
import { supabase } from '../lib/supabase'
import type { Club } from '../lib/types'
import { Badge, Button, Card, Empty, FormModal, Loaded, SearchField, Select, TextField, toast, useForm } from '../components/ui'

/** Vorauswahl für die Mitgliederliste, wenn man von einem Verein dorthin wechselt */
export const memberClub: { current: string } = { current: '' }

type Dialog = { kind: 'new' } | { kind: 'rename' | 'invite' | 'delete'; club: Club }

/** Verwaltung für Global Admins: Vereine anlegen, umbenennen und löschen */
export function Clubs() {
  const { clubs, club: current, setClub, refresh } = useMe()
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('')
  const [sort, setSort] = useState('name')
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const state = useLoad(async () => {
    const roles: { club_id: string | null; role: string }[] = []
    for (let from = 0; ; from += 1000) {
      const page = await q<typeof roles>(supabase.from('user_roles').select('club_id, role').order('user_id').range(from, from + 999))
      roles.push(...page)
      if (page.length < 1000) return roles
    }
  }, [clubs])
  const saved = async () => { await refresh(); state.reload() }
  return (
    <>
      <p className="text-ink-soft">Jeder Verein hat eigene Admins, Mitglieder, Termine, Nachrichten, Bestellungen, Kontakte, Links und Schwarmmeldungen. Fragen, Glossar und Kleinanzeigen für die ganze App nutzen alle gemeinsam.</p>
      <Button full onClick={() => setDialog({ kind: 'new' })}><LuPlus className="size-5" /> Verein anlegen</Button>
      <Loaded state={state}>
        {(roles) => {
          if (!clubs.length) return <Empty title="Noch kein Verein" text="Lege den ersten Verein an und lade dessen Admin ein." />
          const term = search.trim().toLowerCase()
          const rows = clubs.map((c) => { const people = roles.filter((r) => r.club_id === c.id); return { club: c, members: people.length, admins: people.filter((r) => r.role === 'admin').length } })
          const list = rows.filter((r) => `${r.club.name} ${r.club.short}`.toLowerCase().includes(term) && (!filter || (filter === 'ohne' ? !r.admins : r.admins > 0)))
            .sort((a, b) => (sort === 'kuerzel' ? a.club.short.localeCompare(b.club.short, 'de') : sort === 'mitglieder' ? b.members - a.members : a.club.name.localeCompare(b.club.name, 'de')))
          return (
            <>
              <SearchField label="Name oder Kürzel suchen" value={search} onChange={setSearch} />
              <div className="grid grid-cols-2 gap-3">
                <Select label="Zeigen" options={{ mit: 'Mit Admin', ohne: 'Ohne Admin' }} empty="Alle" value={filter} onChange={setFilter} />
                <Select label="Sortieren" options={{ name: 'Nach Name', kuerzel: 'Nach Kürzel', mitglieder: 'Meiste Mitglieder' }} value={sort} onChange={setSort} />
              </div>
              {list.length ? (
                <Card>
                  <p className="pb-2 font-bold">{list.length === 1 ? 'Ein Verein' : `${list.length} Vereine`}</p>
                  <ul>
                    {list.map(({ club: c, members, admins }) => (
                      <li key={c.id} className="border-t border-honey-200">
                        <details className="group">
                          <summary className="flex min-h-14 list-none items-center gap-3 py-2 [&::-webkit-details-marker]:hidden">
                            <span className="w-20 shrink-0 rounded-lg bg-ink px-2 py-1 text-center font-extrabold text-honey-400 [overflow-wrap:anywhere]">{c.short}</span>
                            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]"><b>{c.name}</b><span className="block text-sm text-ink-soft">{members === 1 ? 'Ein Mitglied' : `${members || 'Keine'} Mitglieder`}, davon {admins === 1 ? 'ein Admin' : `${admins || 'keine'} Admins`}</span></span>
                            {!admins && <Badge tone="red">Ohne Admin</Badge>}
                            <LuChevronDown className="size-5 shrink-0 text-ink-soft group-open:rotate-180" aria-hidden />
                          </summary>
                          <div className="flex flex-wrap gap-2 pb-4">
                            <Button onClick={() => { setClub(c.id); navigate('/verein') }}><LuDoorOpen className="size-5" /> Öffnen</Button>
                            <Button variant="soft" onClick={() => { memberClub.current = c.id; navigate('/verwaltung') }}><LuUsers className="size-5" /> Mitglieder</Button>
                            <Button variant="soft" onClick={() => setDialog({ kind: 'invite', club: c })}><LuMailPlus className="size-5" /> Admin einladen</Button>
                            <Button variant="ghost" className="px-0!" label={`${c.name} bearbeiten`} onClick={() => setDialog({ kind: 'rename', club: c })}><LuPencil className="size-5" /></Button>
                            <Button variant="ghost" className="px-0!" label={`${c.name} löschen`} onClick={() => setDialog({ kind: 'delete', club: c })}><LuTrash2 className="size-5" /></Button>
                          </div>
                        </details>
                      </li>
                    ))}
                  </ul>
                </Card>
              ) : <Empty title="Kein Verein gefunden" text="Zu Suche und Filter passt keiner." />}
            </>
          )
        }}
      </Loaded>
      {(dialog?.kind === 'new' || dialog?.kind === 'rename') && <ClubForm club={dialog.kind === 'rename' ? dialog.club : null} onClose={() => setDialog(null)} onSaved={saved} />}
      {dialog?.kind === 'invite' && <InviteAdmin club={dialog.club} onClose={() => setDialog(null)} onSaved={saved} />}
      {dialog?.kind === 'delete' && <DeleteClub club={dialog.club} onClose={() => setDialog(null)} onSaved={async () => { if (current?.id === dialog.club.id) setClub(''); await saved() }} />}
    </>
  )
}

const inviteAdmin = (clubId: string, email: string, name: string) =>
  callFunction('admin-members', { action: 'invite', email: email.trim(), full_name: name.trim(), role: 'admin', club_id: clubId })

/** Anfangsbuchstaben der wichtigen Wörter: "Imkerverein Haiger und Umgebung" wird zu IHU. Ist das vergeben, wird durchgezählt. */
function suggestShort(name: string, taken: string[]) {
  const words = name.replace(/\be\.?\s?V\.?(?=\s|$)/gi, '').split(/[^\p{L}\d]+/u).filter((w) => w && !/^(und|der|die|das|des|für|im|in|am|an|von|vom|zu|e|v)$/i.test(w))
  const upper = (t: string) => t.toUpperCase().replace(/[^A-ZÄÖÜ0-9]/g, '')
  const base = words.length > 1 ? upper(words.map((w) => w[0]).join('')).slice(0, 6) : upper(words[0] ?? '').slice(0, 4)
  if (base.length < 2) return base
  let short = base
  for (let n = 2; taken.includes(short); n++) short = base + n
  return short
}

function ClubForm({ club, onClose, onSaved }: { club: Club | null; onClose: () => void; onSaved: () => Promise<void> }) {
  const { clubs } = useMe()
  const { f, set } = useForm({ name: club?.name ?? '', email: '', person: '' })
  const [typed, setTyped] = useState<string | null>(club?.short ?? null)
  const short = typed ?? suggestShort(f.name, clubs.map((c) => c.short))
  const save = async () => {
    const name = f.name.trim()
    if (name.length < 3) throw new UserError('Der Vereinsname braucht mindestens 3 Zeichen.')
    if (!/^[A-ZÄÖÜ0-9]{2,8}$/.test(short)) throw new UserError('Das Kürzel braucht 2 bis 8 Buchstaben oder Ziffern.')
    const other = clubs.filter((c) => c.id !== club?.id)
    if (other.some((c) => c.short === short)) throw new UserError(`Das Kürzel ${short} gehört schon zu einem anderen Verein.`)
    if (other.some((c) => c.name === name)) throw new UserError('Einen Verein mit diesem Namen gibt es schon.')
    const saved = await q<Club>(club
      ? supabase.from('clubs').update({ name, short }).eq('id', club.id).select().single()
      : supabase.from('clubs').insert({ name, short }).select().single())
    let problem = ''
    // Der Verein besteht schon: Eine gescheiterte Einladung lässt sich in der Liste nachholen.
    if (!club && f.email.trim()) await inviteAdmin(saved.id, f.email, f.person).catch((e: unknown) => { problem = errorText(e) })
    await onSaved()
    if (problem) toast(`Verein angelegt, aber die Einladung ging nicht raus: ${problem}`, 'error')
    else toast(club ? 'Verein gespeichert' : f.email.trim() ? 'Verein angelegt und Admin eingeladen' : 'Verein angelegt')
  }
  return (
    <FormModal title={club ? 'Verein bearbeiten' : 'Verein anlegen'} submit={club ? 'Speichern' : 'Anlegen'} onSave={save} onClose={onClose}>
      <TextField label="Name des Vereins" required maxLength={120} value={f.name} onChange={set('name')} />
      <TextField label="Kürzel" required maxLength={8} hint={`Daraus entstehen die Rollen ${short || '…'} und Admin ${short || '…'}`} value={short} onChange={(v) => setTyped(v.toUpperCase())} />
      {!club && (
        <fieldset className="grid gap-4">
          <legend className="mb-2 font-bold">Ersten Admin einladen (kann auch später passieren)</legend>
          <TextField label="E-Mail" type="email" value={f.email} onChange={set('email')} />
          <TextField label="Name" maxLength={120} value={f.person} onChange={set('person')} />
        </fieldset>
      )}
    </FormModal>
  )
}

function InviteAdmin({ club, onClose, onSaved }: { club: Club; onClose: () => void; onSaved: () => Promise<void> }) {
  const { f, set } = useForm({ email: '', name: '' })
  return (
    <FormModal title="Admin einladen" submit="Einladung senden" onClose={onClose} onSave={async () => {
      await inviteAdmin(club.id, f.email, f.name)
      toast(`Einladung an ${f.email.trim()} verschickt`)
      await onSaved()
    }}>
      <p>Die Person wird Admin im Verein <b>{club.name}</b>. Hat sie schon ein Konto, gib ihr die Rolle stattdessen unter „Mitglieder“.</p>
      <TextField label="E-Mail" type="email" required value={f.email} onChange={set('email')} />
      <TextField label="Name" maxLength={120} value={f.name} onChange={set('name')} />
    </FormModal>
  )
}

function DeleteClub({ club, onClose, onSaved }: { club: Club; onClose: () => void; onSaved: () => Promise<void> }) {
  const { f, set } = useForm({ name: '' })
  return (
    <FormModal title="Verein löschen" submit="Endgültig löschen" onClose={onClose} onSave={async () => {
      if (f.name.trim() !== club.name) throw new UserError('Der eingegebene Name stimmt nicht überein.')
      const photos = await q<{ photo_path: string | null }[]>(supabase.from('contacts').select('photo_path').eq('club_id', club.id))
      await removeImages('contact-photos', photos.flatMap((p) => p.photo_path ?? []))
      await q(supabase.rpc('delete_club', { _id: club.id }))
      toast('Verein gelöscht')
      await onSaved()
    }}>
      <p>Termine, Nachrichten, Bestellungen, Kontakte, Links und Schwarmmeldungen von <b>{club.name}</b> werden endgültig gelöscht. Die Mitglieder behalten Konto und Völker und werden auf Standard gesetzt.</p>
      <TextField label="Zur Bestätigung den Vereinsnamen eingeben" required value={f.name} onChange={set('name')} />
    </FormModal>
  )
}
