import { useState } from 'react'
import { LuBell, LuBellRing, LuPencil, LuPlus, LuTrash2 } from 'react-icons/lu'
import { useMe } from '../lib/auth'
import { q, useLoad } from '../lib/data'
import { fmtDate, isoDay, UserError } from '../lib/format'
import { webAddress } from '../lib/web'
import { notifyMembers } from '../lib/notify'
import { supabase } from '../lib/supabase'
import type { News, PollData } from '../lib/types'
import { ClubSwitch } from '../components/ClubSwitch'
import { NewsBody } from '../components/NewsBody'
import { Poll } from '../components/Poll'
import { pollResult } from '../lib/polls'
import { Badge, Button, Card, Check, confirmAction, Empty, FormModal, Loaded, TextArea, TextField, toast, useAction, useForm } from '../components/ui'

const expired = (n: News) => Boolean(n.valid_until && n.valid_until < isoDay())

interface Reach { members: number; agreed: number }

/** Verwaltung und Vereinsbereich: Nachrichten für die Startseite der Vereinsmitglieder */
export function Messages({ inClub = false }: { inClub?: boolean }) {
  const { club } = useMe()
  const [limit, setLimit] = useState(20)
  const [edit, setEdit] = useState<News | 'new' | null>(null)
  const { busy, run } = useAction()
  const news = useLoad(() => q<News[]>(supabase.from('news').select('*').eq('club_id', club!.id).order('created_at', { ascending: false }).limit(limit + 1)), [limit, club!.id])
  const reach = useLoad(async (): Promise<Reach> => {
    const [roles, agreed] = await Promise.all([
      q<{ user_id: string }[]>(supabase.from('user_roles').select('user_id').eq('club_id', club!.id).limit(1000)),
      q<{ id: string }[]>(supabase.from('profiles').select('id').eq('status', 'active').eq('notify_news', true).limit(1000)),
    ])
    const yes = new Set(agreed.map((p) => p.id))
    return { members: roles.length, agreed: roles.filter((r) => yes.has(r.user_id)).length }
  }, [club!.id])

  const remove = async (n: News) => {
    if (!(await confirmAction('Nachricht löschen?', `„${n.title}“ verschwindet von der Startseite aller Vereinsmitglieder.`))) return
    if (await run(() => q(supabase.from('news').delete().eq('id', n.id)))) { toast('Nachricht gelöscht'); news.reload() }
  }
  const send = async (n: News) => {
    if (!(await confirmAction('Benachrichtigung senden?', `Alle Vereinsmitglieder, die zugestimmt haben, werden über „${n.title}“ benachrichtigt. Das geht pro Nachricht nur einmal.`, 'Senden', 'primary'))) return
    await run(async () => { await notifyMembers('news', n.id, 'Benachrichtigung gesendet'); await news.reload() })
  }
  return (
    <>
      {!inClub && <ClubSwitch />}
      <Card className="flex flex-wrap items-center gap-4">
        <LuBellRing className="size-8 shrink-0 text-honey-500" aria-hidden />
        <p className="min-w-0 flex-1 basis-52">
          Nachrichten erscheinen auf der Startseite aller Mitglieder von {club!.name}.
          {reach.data && <> <b>{reach.data.agreed} von {reach.data.members}</b> haben Benachrichtigungen zugestimmt.</>}
        </p>
        <Button className="w-full sm:w-auto" onClick={() => setEdit('new')}><LuPlus className="size-5" /> Nachricht schreiben</Button>
      </Card>
      <Loaded state={news} text="Nachrichten werden geladen …">
        {(list) => list.length ? (
          <div className="grid gap-3">
            {list.slice(0, limit).map((n) => (
              <Card key={n.id}>
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <h3 className="text-xl font-extrabold [overflow-wrap:anywhere]">{n.title}</h3>
                    <time className="text-sm text-ink-soft">{fmtDate(n.created_at)}</time>
                  </div>
                  <div className="-mr-2 -mt-2 flex">
                    <Button variant="ghost" className="px-0!" label="Bearbeiten" onClick={() => setEdit(n)}><LuPencil className="size-5" /></Button>
                    <Button variant="ghost" className="px-0!" label="Löschen" disabled={busy} onClick={() => remove(n)}><LuTrash2 className="size-5" /></Button>
                  </div>
                </div>
                <NewsBody item={n} short />
                {n.poll && <Poll item={n} />}
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {n.valid_until && (expired(n) ? <Badge tone="grey">Abgelaufen am {fmtDate(n.valid_until)}</Badge> : <Badge>Gültig bis {fmtDate(n.valid_until)}</Badge>)}
                  {n.notified_at
                    ? <Badge tone="green"><LuBell className="size-4" /> Benachrichtigt am {fmtDate(n.notified_at)}</Badge>
                    : !expired(n) && <Button variant="soft" disabled={busy} onClick={() => send(n)}><LuBell className="size-5" /> Mitglieder benachrichtigen</Button>}
                </div>
              </Card>
            ))}
            {list.length > limit && <Button variant="soft" onClick={() => setLimit(limit + 20)}>Ältere anzeigen</Button>}
          </div>
        ) : <Empty title="Noch keine Nachrichten" text="Schreibe die erste Nachricht an deinen Verein." />}
      </Loaded>
      {edit && <MessageForm item={edit === 'new' ? null : edit} reach={reach.data} onClose={() => setEdit(null)} onSaved={news.reload} />}
    </>
  )
}

function MessageForm({ item, reach, onClose, onSaved }: { item: News | null; reach: Reach | null; onClose: () => void; onSaved: () => void }) {
  const { club } = useMe()
  const { f, set } = useForm({ title: item?.title ?? '', body: item?.body ?? '', until: item?.valid_until ?? '', notify: !item })
  const [links, setLinks] = useState((item?.links ?? []).map((l) => ({ key: crypto.randomUUID(), ...l })))
  const patch = (key: string, part: { label?: string; url?: string }) => setLinks(links.map((l) => (l.key === key ? { ...l, ...part } : l)))
  const [poll, setPoll] = useState(Boolean(item?.poll))
  const { f: p, set: setP } = useForm({ multiple: item?.poll?.multiple ?? false, named: item?.poll?.named ?? false, ends: item?.poll?.ends_on ?? '' })
  const [options, setOptions] = useState((item?.poll?.options ?? ['', '']).map((text) => ({ key: crypto.randomUUID(), text })))
  const votes = useLoad(async () => (item?.poll ? (await pollResult(item.id))?.voters ?? 0 : 0), [item?.id])
  const locked = Boolean(item?.poll) && votes.data !== 0
  const pollData = (): PollData | null => {
    if (!poll) return null
    const list = options.map((o) => o.text.trim()).filter(Boolean)
    if (list.length < 2) throw new UserError('Eine Abstimmung braucht mindestens zwei Antworten.')
    if (new Set(list.map((x) => x.toLowerCase())).size < list.length) throw new UserError('Zwei Antworten sind gleich. Bitte ändere eine davon.')
    if (p.ends && p.ends < isoDay() && p.ends !== item?.poll?.ends_on) throw new UserError('Das Ende der Abstimmung liegt in der Vergangenheit.')
    if (p.ends && f.until && p.ends > f.until) throw new UserError('Die Abstimmung kann nicht länger laufen, als die Nachricht gültig ist.')
    return { options: list, multiple: p.multiple, named: p.named, ends_on: p.ends || null }
  }
  const save = async () => {
    if (f.until && f.until < isoDay() && f.until !== item?.valid_until) throw new UserError('Das Ablaufdatum liegt in der Vergangenheit.')
    const row = {
      title: f.title.trim(), body: f.body.trim(), valid_until: f.until || null, poll: pollData(),
      links: links.filter((l) => l.label.trim() || l.url.trim()).map((l) => {
        if (!l.url.trim()) throw new UserError(`Bitte gib für „${l.label.trim()}“ eine Adresse ein.`)
        const url = webAddress(l.url)
        return { label: l.label.trim() || new URL(url).hostname, url }
      }),
    }
    const saved = await q<News>(item
      ? supabase.from('news').update(row).eq('id', item.id).select().single()
      : supabase.from('news').insert({ ...row, club_id: club!.id }).select().single())
    if (!item && f.notify) await notifyMembers('news', saved.id, 'Nachricht veröffentlicht')
    else toast(item ? 'Änderungen gespeichert' : 'Nachricht veröffentlicht')
    onSaved()
  }
  return (
    <FormModal title={item ? 'Nachricht bearbeiten' : 'Nachricht schreiben'} submit={item ? 'Speichern' : 'Veröffentlichen'} onSave={save} onClose={onClose}>
      <TextField label="Überschrift" required value={f.title} onChange={set('title')} />
      <TextArea label="Nachricht" required rows={7} maxLength={20000} value={f.body} onChange={set('body')} />
      <fieldset className="grid gap-3">
        <legend className="mb-2 font-bold">Links</legend>
        {links.map((l) => (
          <div key={l.key} className="grid gap-3 rounded-2xl bg-white p-3 ring-1 ring-honey-200">
            <TextField label="Bezeichnung" maxLength={100} placeholder="z. B. Zur Anmeldung" value={l.label} onChange={(label) => patch(l.key, { label })} />
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
              <TextField label="Adresse" maxLength={2000} placeholder="www.beispiel.de" value={l.url} onChange={(url) => patch(l.key, { url })} />
              <Button variant="ghost" className="px-0!" label="Link entfernen" onClick={() => setLinks(links.filter((x) => x.key !== l.key))}><LuTrash2 className="size-5" /></Button>
            </div>
          </div>
        ))}
        {links.length < 5 && <Button variant="soft" onClick={() => setLinks([...links, { key: crypto.randomUUID(), label: '', url: '' }])}><LuPlus className="size-5" /> Link hinzufügen</Button>}
      </fieldset>
      <fieldset className="grid gap-3">
        <legend className="mb-2 font-bold">Abstimmung</legend>
        {locked ? (
          <p className="text-ink-soft">{votes.loading ? 'Abstimmung wird geprüft …' : 'Es wurde schon abgestimmt. Du kannst nur noch das Ende ändern.'}</p>
        ) : <Check label="Abstimmung anhängen" checked={poll} onChange={setPoll} />}
        {poll && !locked && (
          <>
            <p className="text-sm text-ink-soft">Schreibe die Frage oben in die Überschrift.</p>
            {options.map((o, i) => (
              <div key={o.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
                <TextField label={`Antwort ${i + 1}`} maxLength={100} placeholder={['z. B. Ja, ich bin dabei', 'z. B. Nein'][i] ?? ''} value={o.text} onChange={(text) => setOptions(options.map((x) => (x.key === o.key ? { ...x, text } : x)))} />
                {options.length > 2 && <Button variant="ghost" className="px-0!" label={`Antwort ${i + 1} entfernen`} onClick={() => setOptions(options.filter((x) => x.key !== o.key))}><LuTrash2 className="size-5" /></Button>}
              </div>
            ))}
            {options.length < 10 && <Button variant="soft" onClick={() => setOptions([...options, { key: crypto.randomUUID(), text: '' }])}><LuPlus className="size-5" /> Antwort hinzufügen</Button>}
            <Check label="Mehrere Antworten erlauben" checked={p.multiple} onChange={setP('multiple')} />
            <div>
              <Check label="Admins sehen, wer wie abgestimmt hat" checked={p.named} onChange={setP('named')} />
              <p className="text-sm text-ink-soft">{p.named ? 'Das steht vor dem Abstimmen dabei.' : 'Ohne Haken ist die Abstimmung geheim: Alle sehen nur die Summen.'}</p>
            </div>
          </>
        )}
        {poll && <TextField label="Abstimmen bis" type="date" hint="Leer lassen, wenn es kein festes Ende gibt." value={p.ends} onChange={setP('ends')} />}
      </fieldset>
      <TextField label="Gültig bis" type="date" hint="Danach verschwindet die Nachricht von der Startseite. Leer lassen, wenn sie unbegrenzt stehen bleiben soll." value={f.until} onChange={set('until')} />
      {item
        ? <p className="text-ink-soft">Die Änderung erscheint sofort auf der Startseite. Eine neue Benachrichtigung wird nicht verschickt.</p>
        : (
          <div>
            <Check label="Vereinsmitglieder benachrichtigen" checked={f.notify} onChange={set('notify')} />
            <p className="text-sm text-ink-soft">Es werden nur Mitglieder benachrichtigt, die zugestimmt haben{reach ? ` (${reach.agreed} von ${reach.members})` : ''}. Auf der Startseite sehen alle die Nachricht.</p>
          </div>
        )}
    </FormModal>
  )
}
