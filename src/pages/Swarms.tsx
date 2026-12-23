import { useState } from 'react'
import { LuCheck, LuMap, LuMapPin, LuPhone, LuPlus, LuTrash2 } from 'react-icons/lu'
import { useMe } from '../lib/auth'
import { adminTags, callFunction, q, useLoad } from '../lib/data'
import { fmtDateTime, orNull, UserError } from '../lib/format'
import { supabase } from '../lib/supabase'
import type { Role, SwarmReport } from '../lib/types'
import { AdminTag, Badge, Button, Card, confirmAction, Empty, FormModal, Loaded, TextArea, TextField, toast, useAction, useForm } from '../components/ui'

export function Swarms() {
  const { club } = useMe()
  const [adding, setAdding] = useState(false)
  const state = useLoad(async () => {
    const list = await q<SwarmReport[]>(supabase.from('swarm_reports').select('*').eq('club_id', club!.id).order('created_at', { ascending: false }).limit(50))
    return { list, tagOf: await adminTags(list.flatMap((s) => [s.reporter_id, s.taken_by])) }
  }, [club!.id])
  return (
    <>
      <Button full onClick={() => setAdding(true)}><LuPlus className="size-5" /> Schwarm melden</Button>
      <Loaded state={state} text="Schwarmmeldungen werden geladen …">
        {({ list, tagOf }) => {
          const open = list.filter((s) => !s.taken_at)
          const taken = list.filter((s) => s.taken_at).slice(0, 10)
          return (
            <>
              {open.length ? <div className="grid gap-3">{open.map((s) => <SwarmCard key={s.id} swarm={s} tagOf={tagOf} onChanged={state.reload} />)}</div>
                : <Empty title="Gerade kein Schwarm gemeldet" text="Hast du einen gesehen? Melde ihn, dann kann ihn jemand aus dem Verein einfangen." />}
              {taken.length > 0 && <><h2 className="text-xl font-extrabold">Schon übernommen</h2><div className="grid gap-3">{taken.map((s) => <SwarmCard key={s.id} swarm={s} tagOf={tagOf} onChanged={state.reload} />)}</div></>}
            </>
          )
        }}
      </Loaded>
      {adding && <SwarmForm onClose={() => setAdding(false)} onSaved={state.reload} />}
    </>
  )
}

function SwarmCard({ swarm: s, tagOf, onChanged }: { swarm: SwarmReport; tagOf: (id: string | null) => Role | null; onChanged: () => void }) {
  const { me, clubAdmin } = useMe()
  const { busy, run } = useAction()
  const take = (yes: boolean) => run(async () => {
    const ok = await q<boolean>(supabase.rpc('take_swarm', { _id: s.id, _take: yes }))
    onChanged()
    if (!ok) throw new UserError('Jemand anderes war schneller. Die Liste ist jetzt aktuell.')
    toast(yes ? 'Du übernimmst den Schwarm' : 'Der Schwarm ist wieder frei')
    if (yes) callFunction('notify', { type: 'swarm_taken', id: s.id }).catch(() => undefined)
  })
  const remove = async () => {
    if (!(await confirmAction('Meldung löschen?', 'Die Schwarmmeldung verschwindet für alle.'))) return
    if (await run(() => q(supabase.from('swarm_reports').delete().eq('id', s.id)))) { toast('Meldung gelöscht'); onChanged() }
  }
  const link = 'flex min-h-12 min-w-0 items-center gap-3 rounded-xl bg-honey-100 px-3 font-bold [overflow-wrap:anywhere] hover:bg-honey-200'
  return (
    <Card className={s.taken_at ? 'opacity-80' : 'ring-2! ring-honey-500!'}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          {s.taken_at ? <Badge tone="green"><LuCheck className="size-4" /> {s.taken_by === me.id ? 'Du kümmerst dich' : `${s.taken_name || 'Jemand'} kümmert sich`}{s.taken_by !== me.id && <AdminTag role={tagOf(s.taken_by)} />}</Badge> : <Badge tone="red">Noch frei</Badge>}
          <h3 className="mt-2 flex items-start gap-2 text-xl font-extrabold [overflow-wrap:anywhere]"><LuMapPin className="mt-1 size-5 shrink-0" aria-hidden /> {s.location}</h3>
          <p className="text-sm text-ink-soft">{fmtDateTime(s.created_at)}, gemeldet von {s.reporter_id === me.id ? 'dir' : s.reporter_name || 'einem Mitglied'} {s.reporter_id !== me.id && <AdminTag role={tagOf(s.reporter_id)} />}</p>
        </div>
        {(s.reporter_id === me.id || clubAdmin) && <Button variant="ghost" className="-mr-2 -mt-2 px-0!" label="Meldung löschen" disabled={busy} onClick={remove}><LuTrash2 className="size-5" /></Button>}
      </div>
      {s.details && <p className="mt-2 whitespace-pre-line [overflow-wrap:anywhere]">{s.details}</p>}
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <a className={link} href={`tel:${s.phone.replace(/[^+\d]/g, '')}`}><LuPhone className="size-5 shrink-0" aria-label="Anrufen" /> <span>{s.contact_name && <span className="block">{s.contact_name}</span>}{s.phone}</span></a>
        <a className={link} href={`https://www.openstreetmap.org/search?query=${encodeURIComponent(s.location)}`} target="_blank" rel="noopener noreferrer"><LuMap className="size-5 shrink-0" aria-hidden /> Auf der Karte suchen</a>
      </div>
      {!s.taken_at && <Button full className="mt-3" busy={busy} onClick={() => take(true)}>Ich kümmere mich</Button>}
      {s.taken_at && (s.taken_by === me.id || clubAdmin) && <Button variant="ghost" className="mt-2" busy={busy} onClick={() => take(false)}>Wieder freigeben</Button>}
    </Card>
  )
}

function SwarmForm({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { f, set } = useForm({ location: '', contact: '', phone: '', details: '' })
  const { club } = useMe()
  const locate = useAction()
  const here = () => locate.run(async () => {
    const pos = await new Promise<GeolocationPosition>((ok, no) => {
      if (!navigator.geolocation) no(new Error())
      else navigator.geolocation.getCurrentPosition(ok, no, { enableHighAccuracy: true, timeout: 15_000 })
    }).catch(() => { throw new UserError('Der Standort ließ sich nicht ermitteln. Bitte beschreibe den Ort mit Worten.') })
    const spot = `${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}`
    set('location')(f.location.trim() ? `${f.location.trim()} (${spot})` : spot)
  })
  const save = async () => {
    if (f.contact.trim().length < 2) throw new UserError('Bitte gib eine Ansprechperson an.')
    if (f.phone.replace(/\D/g, '').length < 5) throw new UserError('Bitte gib eine vollständige Telefonnummer an.')
    const id = crypto.randomUUID()
    await q(supabase.from('swarm_reports').insert({ id, club_id: club!.id, location: f.location.trim(), contact_name: f.contact.trim(), phone: f.phone.trim(), details: orNull(f.details) }))
    onSaved()
    // Die Meldung steht schon in der App; nur die Benachrichtigung kann noch scheitern, und das muss man hier wissen.
    try {
      const { sent } = await callFunction('notify', { type: 'swarm', id })
      toast(sent ? `Schwarm gemeldet, ${sent === 1 ? 'ein Mitglied' : `${sent} Mitglieder`} benachrichtigt` : 'Schwarm gemeldet')
    } catch {
      toast('Schwarm gemeldet, aber die Mitglieder konnten nicht benachrichtigt werden. Ruf am besten jemanden an.', 'error')
    }
  }
  return (
    <FormModal title="Schwarm melden" submit="Melden" onSave={save} onClose={onClose}>
      <TextField label="Wo ist der Schwarm?" required maxLength={300} placeholder="Straße, Ort oder Beschreibung" value={f.location} onChange={set('location')} />
      <Button variant="soft" busy={locate.busy} onClick={here}><LuMapPin className="size-5" /> Meinen Standort einsetzen</Button>
      <TextField label="Ansprechperson" required maxLength={120} hint="Wer ist vor Ort erreichbar? Du selbst oder zum Beispiel jemand vom Grundstück." value={f.contact} onChange={set('contact')} />
      <TextField label="Telefonnummer der Ansprechperson" type="tel" required hint="Alle Vereinsmitglieder können Name und Nummer sehen. Frag andere Personen vorher, ob das in Ordnung ist." value={f.phone} onChange={set('phone')} />
      <TextArea label="Weitere Angaben" rows={3} maxLength={1000} hint="Zum Beispiel Höhe, Größe oder ob eine Leiter nötig ist" value={f.details} onChange={set('details')} />
    </FormModal>
  )
}
