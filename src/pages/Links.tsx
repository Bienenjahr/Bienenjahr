import { useState } from 'react'
import { LuCheck, LuExternalLink, LuPencil, LuPlus, LuTrash2 } from 'react-icons/lu'
import { useMe } from '../lib/auth'
import { callFunction, q, useLoad } from '../lib/data'
import { orNull } from '../lib/format'
import { webAddress } from '../lib/web'
import { supabase } from '../lib/supabase'
import { LINK_CATEGORIES } from '../lib/types'
import type { ClubLink } from '../lib/types'
import { Badge, Button, Card, confirmAction, Empty, FormModal, Loaded, Select, TextField, toast, useAction, useForm } from '../components/ui'

const domain = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, '') } catch { return url } }

/** Bereich mit Vorschlägen: Admins geben frei oder lehnen ab, Mitglieder sehen ihre eigenen */
function Proposals({ list, onEdit, onChanged }: { list: ClubLink[]; onEdit: (l: ClubLink) => void; onChanged: () => void }) {
  const { clubAdmin } = useMe()
  const { busy, run } = useAction()
  const names = useLoad(async () => {
    const ids = [...new Set(list.map((l) => l.suggested_by).filter(Boolean))]
    const rows = clubAdmin && ids.length ? await q<{ id: string; full_name: string; email: string }[]>(supabase.from('profiles').select('id, full_name, email').in('id', ids)) : []
    return new Map(rows.map((p) => [p.id, p.full_name || p.email]))
  }, [list, clubAdmin])
  const approve = (l: ClubLink) => run(async () => {
    await q(supabase.from('club_links').update({ status: 'approved' }).eq('id', l.id).select().single())
    toast('Link freigegeben')
    callFunction('notify', { type: 'link_approved', id: l.id }).catch(() => undefined)
    onChanged()
  })
  const remove = async (l: ClubLink) => {
    const ok = clubAdmin
      ? await confirmAction('Vorschlag ablehnen?', `„${l.title}“ wird entfernt.`, 'Ablehnen')
      : await confirmAction('Vorschlag zurückziehen?', `„${l.title}“ wird entfernt.`, 'Zurückziehen')
    if (ok && await run(() => q(supabase.from('club_links').delete().eq('id', l.id)))) { toast(clubAdmin ? 'Vorschlag abgelehnt' : 'Vorschlag zurückgezogen'); onChanged() }
  }
  return (
    <section className="grid gap-2">
      <h2 className="text-xl font-extrabold">{clubAdmin ? 'Vorgeschlagene Links' : 'Deine Vorschläge'}</h2>
      <Card className="bg-honey-100! py-1!">
        <ul>
          {list.map((l) => (
            <li key={l.id} className="border-b border-honey-200 py-3 last:border-0">
              {!clubAdmin && <Badge tone="grey">Wartet auf Freigabe</Badge>}
              <p className="text-lg font-extrabold leading-snug [overflow-wrap:anywhere]">{l.title}</p>
              {l.description && <p className="[overflow-wrap:anywhere]">{l.description}</p>}
              {/* Vor der Freigabe die ganze Adresse zeigen, nicht nur die Domain */}
              <a href={l.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 font-bold underline decoration-honey-500 decoration-2 underline-offset-4 [overflow-wrap:anywhere]">
                {l.url} <LuExternalLink className="size-4 shrink-0" aria-hidden />
              </a>
              <p className="text-sm text-ink-soft">{l.category}{clubAdmin && `, vorgeschlagen von ${(l.suggested_by && names.data?.get(l.suggested_by)) || 'einem Mitglied'}`}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {clubAdmin && <Button disabled={busy} onClick={() => approve(l)}><LuCheck className="size-5" /> Freigeben</Button>}
                {clubAdmin && <Button variant="ghost" className="px-0!" label={`${l.title} bearbeiten`} onClick={() => onEdit(l)}><LuPencil className="size-5" /></Button>}
                <Button variant="ghost" disabled={busy} onClick={() => remove(l)}>{clubAdmin ? 'Ablehnen' : 'Zurückziehen'}</Button>
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </section>
  )
}

export function Links() {
  const { me, clubAdmin, club } = useMe()
  const state = useLoad(() => q<ClubLink[]>(supabase.from('club_links').select('*').eq('club_id', club!.id).order('title')), [club!.id])
  const [edit, setEdit] = useState<ClubLink | 'new' | null>(null)
  const { busy, run } = useAction()
  const remove = async (l: ClubLink) => {
    if (!(await confirmAction('Link löschen?', `„${l.title}“ wird für alle Vereinsmitglieder entfernt.`))) return
    if (await run(() => q(supabase.from('club_links').delete().eq('id', l.id)))) { toast('Link gelöscht'); state.reload() }
  }
  return (
    <>
      <Button full onClick={() => setEdit('new')}><LuPlus className="size-5" /> {clubAdmin ? 'Link hinzufügen' : 'Link vorschlagen'}</Button>
      <Loaded state={state} text="Links werden geladen …">
        {(all) => {
          const list = all.filter((l) => l.status === 'approved')
          const pending = all.filter((l) => l.status === 'pending' && (clubAdmin || l.suggested_by === me.id))
          return (
          <>
            {pending.length > 0 && <Proposals list={pending} onEdit={setEdit} onChanged={state.reload} />}
            {LINK_CATEGORIES.map((category) => {
              const part = list.filter((l) => l.category === category)
              return part.length > 0 && (
                <section key={category} className="grid gap-2">
                  <h2 className="text-xl font-extrabold">{category}</h2>
                  <Card className="py-1!">
                    <ul>
                      {part.map((l) => (
                        <li key={l.id} className="flex items-center border-b border-honey-200 last:border-0">
                          <a href={l.url} target="_blank" rel="noopener noreferrer" className="flex min-h-16 min-w-0 flex-1 items-center gap-3 rounded-xl py-2 hover:bg-honey-50">
                            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                              <span className="block text-lg font-extrabold leading-snug">{l.title}</span>
                              {l.description && <span className="block">{l.description}</span>}
                              <span className="block text-sm text-ink-soft">{domain(l.url)}</span>
                            </span>
                            <LuExternalLink className="size-5 shrink-0 text-honey-500" aria-label="Öffnet eine andere Seite" />
                          </a>
                          {clubAdmin && (
                            <div className="flex">
                              <Button variant="ghost" className="px-0!" label={`${l.title} bearbeiten`} onClick={() => setEdit(l)}><LuPencil className="size-5" /></Button>
                              <Button variant="ghost" className="px-0!" label={`${l.title} löschen`} disabled={busy} onClick={() => remove(l)}><LuTrash2 className="size-5" /></Button>
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  </Card>
                </section>
              )
            })}
            {!list.length && <Empty title="Noch keine Links" text={clubAdmin ? 'Sammle hier Webseiten, die für deine Vereinsmitglieder wichtig sind.' : 'Kennst du eine hilfreiche Seite? Schlage sie vor.'} />}
          </>
          )
        }}
      </Loaded>
      {edit && <LinkForm item={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={state.reload} />}
    </>
  )
}

function LinkForm({ item, onClose, onSaved }: { item: ClubLink | null; onClose: () => void; onSaved: () => void }) {
  const { me, clubAdmin, club } = useMe()
  const { f, set } = useForm({ title: item?.title ?? '', url: item?.url ?? '', description: item?.description ?? '', category: item?.category ?? 'Verein' })
  const save = async () => {
    const row = { title: f.title.trim(), url: webAddress(f.url), description: orNull(f.description), category: f.category }
    const saved = await q<ClubLink>(item
      ? supabase.from('club_links').update(row).eq('id', item.id).select().single()
      : supabase.from('club_links').insert({ ...row, club_id: club!.id, ...(clubAdmin ? { status: 'approved' } : { status: 'pending', suggested_by: me.id }) }).select().single())
    if (!clubAdmin) callFunction('notify', { type: 'link_suggested', id: saved.id }).catch(() => undefined)
    toast(clubAdmin ? 'Link gespeichert' : 'Vorschlag eingereicht')
    onSaved()
  }
  return (
    <FormModal title={item ? 'Link bearbeiten' : clubAdmin ? 'Link hinzufügen' : 'Link vorschlagen'} submit={clubAdmin ? 'Speichern' : 'Vorschlagen'} onSave={save} onClose={onClose}>
      <TextField label="Bezeichnung" required maxLength={120} value={f.title} onChange={set('title')} />
      <TextField label="Adresse" required maxLength={2000} placeholder="www.beispiel.de" value={f.url} onChange={set('url')} />
      <TextField label="Kurze Beschreibung" maxLength={300} value={f.description} onChange={set('description')} />
      <Select label="Kategorie" options={LINK_CATEGORIES} value={f.category} onChange={set('category')} />
      {!clubAdmin && <p className="text-ink-soft">Ein Admin prüft deinen Vorschlag. Danach sehen ihn alle Vereinsmitglieder.</p>}
    </FormModal>
  )
}
