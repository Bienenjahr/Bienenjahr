import { useState } from 'react'
import { LuKeyRound, LuLogOut, LuTrash2 } from 'react-icons/lu'
import { useMe } from '../lib/auth'
import { q } from '../lib/data'
import { navigate } from '../lib/router'
import { useLeave } from '../lib/leave'
import { supabase } from '../lib/supabase'
import { roleName } from '../lib/types'
import type { Profile } from '../lib/types'
import { Button, Card, Check, useAction } from '../components/ui'
import { Page } from '../components/Layout'
import { LegalLinks } from './Legal'
import { ShareSettings } from './Shares'
import { DeleteAccount } from './DeleteAccount'
import { PushCard } from './Notifications'

export function Settings() {
  const { me, role, club, clubs } = useMe()
  const { busy, leave } = useLeave()
  const [deleting, setDeleting] = useState(false)
  return (
    <Page title="Einstellungen" back={{ to: '/profil', label: 'Profil' }}>
      <h2 className="text-2xl font-extrabold">Benachrichtigungen</h2>
      <Notifications />
      <PushCard />
      <h2 className="mt-2 text-2xl font-extrabold">Verbundene Konten</h2>
      <ShareSettings />
      <h2 className="mt-2 text-2xl font-extrabold">Konto</h2>
      <Card>
        <p className="[overflow-wrap:anywhere]">Angemeldet als <b>{me.email}</b></p>
        <p>Rolle: <b>{roleName(role, club?.id ?? null, clubs)}</b></p>
        {club && <p>Verein: <b>{club.name}</b></p>}
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="soft" onClick={() => navigate('/passwort-neu')}><LuKeyRound className="size-5" /> Passwort ändern</Button>
          <Button variant="soft" busy={busy} onClick={leave}><LuLogOut className="size-5" /> Abmelden</Button>
        </div>
      </Card>
      <Card>
        <h3 className="text-lg font-extrabold">Konto löschen</h3>
        <p className="mb-3 text-ink-soft">Löscht dein Konto mit all deinen Völkern, Stockkarten und Fotos. Das lässt sich nicht rückgängig machen.</p>
        <Button variant="ghost" className="-ml-2 px-2! text-alarm!" onClick={() => setDeleting(true)}><LuTrash2 className="size-5" /> Mein Konto löschen</Button>
      </Card>
      {deleting && <DeleteAccount onClose={() => setDeleting(false)} />}
      <LegalLinks className="text-ink-soft" />
    </Page>
  )
}

function Notifications() {
  const { me, refresh, isClub } = useMe()
  const { run } = useAction()
  const toggle = (key: keyof Profile) => (value: boolean) => run(async () => {
    await q(supabase.from('profiles').update({ [key]: value }).eq('id', me.id))
    await refresh()
  })
  return (
    <Card>
      <h3 className="text-lg font-extrabold">Worüber möchtest du benachrichtigt werden?</h3>
      <p className="mb-2 text-ink-soft">Du bekommst nur, was du hier einschaltest. Deine Zustimmung kannst du jederzeit zurücknehmen. Erinnerungen, die du selbst anlegst, meldet die App immer.</p>
      {isClub && <Check label="Nachrichten aus dem Verein" checked={me.notify_news} onChange={toggle('notify_news')} />}
      {isClub && <Check label="Termine: neue und Erinnerung am Tag vorher" checked={me.notify_events} onChange={toggle('notify_events')} />}
      {isClub && <Check label="Schwarmmeldungen" checked={me.notify_swarms} onChange={toggle('notify_swarms')} />}
      {isClub && <Check label="Sammelbestellungen" checked={me.notify_feed_orders} onChange={toggle('notify_feed_orders')} />}
      <Check label="Antworten auf meine Fragen" checked={me.notify_answers} onChange={toggle('notify_answers')} />
      <Check label="Neue Fragen von anderen" checked={me.notify_questions} onChange={toggle('notify_questions')} />
      <p className="pl-10 text-sm text-ink-soft">So erfährst du gleich, wenn jemand Hilfe braucht.</p>
    </Card>
  )
}
