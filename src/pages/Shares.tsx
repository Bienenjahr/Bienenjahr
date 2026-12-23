import { useState } from 'react'
import type { FormEvent } from 'react'
import { LuUserPlus, LuUsers } from 'react-icons/lu'
import { useMe } from '../lib/auth'
import { callFunction, q } from '../lib/data'
import { navigate } from '../lib/router'
import { shareName, useShares, viewing } from '../lib/shares'
import type { Share } from '../lib/shares'
import { helperLimit, TIERS } from '../lib/types'
import { supabase } from '../lib/supabase'
import { Badge, Button, Card, Check, confirmAction, Loaded, TextField, toast, useAction } from '../components/ui'

const showColonies = (s: Share) => { viewing.current = s.user_id; navigate('/voelker') }

function Invitation({ share, onChanged }: { share: Share; onChanged: () => void }) {
  const { busy, run } = useAction()
  const accept = () => run(async () => {
    await q(supabase.rpc('share_accept', { _id: share.id }))
    callFunction('notify', { type: 'share_accepted', id: share.id }).catch(() => undefined)
    toast('Verbindung bestätigt')
    onChanged()
  })
  const decline = () => run(async () => { await q(supabase.rpc('share_end', { _id: share.id })); toast('Einladung abgelehnt'); onChanged() })
  return (
    <div className="rounded-xl bg-honey-100 p-3">
      <p className="[overflow-wrap:anywhere]"><b>{shareName(share)}</b>{share.name && ` (${share.email})`} lädt dich ein, die Stockkarten der Völker mit auszufüllen.</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button busy={busy} onClick={accept}>Annehmen</Button>
        <Button variant="ghost" disabled={busy} onClick={decline}>Ablehnen</Button>
      </div>
    </div>
  )
}

/** Offene Einladungen auf der Startseite, sonst unsichtbar */
export function PendingShares() {
  const state = useShares()
  const open = state.data?.filter((s) => s.direction === 'in' && !s.accepted) ?? []
  return open.length ? <Card className="grid gap-3">{open.map((s) => <Invitation key={s.id} share={s} onChanged={state.reload} />)}</Card> : null
}

/** Einstellungen: wer an meinen Völkern mitarbeitet und an wessen Völkern ich mitarbeite */
export function ShareSettings() {
  const { role } = useMe()
  const max = helperLimit(role)
  const state = useShares()
  const [email, setEmail] = useState('')
  const { busy, run } = useAction()
  const invite = (e: FormEvent) => {
    e.preventDefault()
    run(async () => {
      const id = await q<string>(supabase.rpc('share_invite', { _email: email }))
      callFunction('notify', { type: 'share_invite', id }).catch(() => undefined)
      setEmail('')
      toast('Einladung erstellt')
      await state.reload()
    })
  }
  const sites = (s: Share, show: boolean) => run(async () => {
    await q(supabase.rpc('share_sites', { _id: s.id, _show: show }))
    toast(show ? 'Standorte freigegeben' : 'Standorte wieder privat')
    await state.reload()
  })
  const end = async (s: Share) => {
    const [title, text, button] = !s.accepted ? ['Einladung zurückziehen?', `${s.email} kann sie dann nicht mehr annehmen.`, 'Zurückziehen']
      : s.direction === 'out' ? ['Verbindung beenden?', `${shareName(s)} sieht deine Völker dann nicht mehr. Alle Einträge bleiben bei dir.`, 'Beenden']
      : ['Verbindung beenden?', `Du siehst die Völker von ${shareName(s)} dann nicht mehr.`, 'Beenden']
    if (!(await confirmAction(title, text, button))) return
    if (await run(() => q(supabase.rpc('share_end', { _id: s.id })))) {
      if (viewing.current === s.user_id) viewing.current = null
      toast(s.accepted ? 'Verbindung beendet' : 'Einladung zurückgezogen')
      state.reload()
    }
  }
  return (
    <Loaded state={state} text="Verbindungen werden geladen …">
      {(all) => {
        const out = all.filter((s) => s.direction === 'out'), open = all.filter((s) => s.direction === 'in' && !s.accepted), helping = all.filter((s) => s.direction === 'in' && s.accepted)
        return (
          <Card className="grid gap-4">
            {open.map((s) => <Invitation key={s.id} share={s} onChanged={state.reload} />)}
            <div>
              <h3 className="flex items-center gap-2 text-lg font-extrabold"><LuUsers className="size-5 text-honey-500" aria-hidden /> Zusammen an meinen Völkern arbeiten</h3>
              <p className="text-ink-soft">{max === 1 ? 'Eine weitere Person kann deine Völker sehen und die Stockkarten mit ausfüllen.' + (TIERS ? ' Mit Imker Plus sind es 2, mit Unlimited bis zu 5.' : '') : `${max === 2 ? '2' : 'Bis zu 5'} weitere Personen können deine Völker sehen und die Stockkarten mit ausfüllen.`} Die Grunddaten der Völker und deine eigenen Einträge ändern kannst nur du. Bestand, Einkaufsliste und Erinnerungen bleiben privat, deine Standorte auch, solange du sie nicht freigibst.</p>
            </div>
            {out.length > 0 && (
              <ul>
                {out.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-honey-200 py-2">
                    <div className="min-w-0 [overflow-wrap:anywhere]"><p className="font-bold">{shareName(s)}</p>{s.name && <p className="text-sm text-ink-soft">{s.email}</p>}</div>
                    <div className="flex items-center gap-1"><Badge tone={s.accepted ? 'green' : 'grey'}>{s.accepted ? 'Verbunden' : 'Eingeladen'}</Badge><Button variant="ghost" disabled={busy} onClick={() => end(s)}>{s.accepted ? 'Beenden' : 'Zurückziehen'}</Button></div>
                    <div className="w-full"><Check label="Darf meine Standorte sehen" checked={s.show_sites} onChange={(v) => sites(s, v)} /></div>
                  </li>
                ))}
              </ul>
            )}
            {out.length < max && (
              <form onSubmit={invite} className="grid gap-3">
                <TextField label="E-Mail-Adresse der anderen Person" type="email" required maxLength={254} value={email} onChange={setEmail}
                  hint="Sie braucht ein Konto mit genau dieser Adresse und muss zustimmen. Vorher sieht sie nichts." />
                <Button type="submit" busy={busy}><LuUserPlus className="size-5" /> Einladen</Button>
              </form>
            )}
            {helping.length > 0 && (
              <div className="border-t border-honey-200 pt-3">
                <h3 className="text-lg font-extrabold">Völker, an denen ich mitarbeite</h3>
                <ul>
                  {helping.map((s) => (
                    <li key={s.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2">
                      <p className="min-w-0 font-bold [overflow-wrap:anywhere]">{shareName(s)}</p>
                      <div className="flex gap-1"><Button variant="soft" onClick={() => showColonies(s)}>Ansehen</Button><Button variant="ghost" disabled={busy} onClick={() => end(s)}>Beenden</Button></div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Card>
        )
      }}
    </Loaded>
  )
}
