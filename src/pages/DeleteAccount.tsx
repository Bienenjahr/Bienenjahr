import { useState } from 'react'
import { LuBookOpenCheck } from 'react-icons/lu'
import { useMe } from '../lib/auth'
import { callFunction, q, useLoad } from '../lib/data'
import { UserError } from '../lib/format'
import { discard, useSync } from '../lib/offline'
import { forgetAccount } from '../lib/push'
import { navigate } from '../lib/router'
import { supabase } from '../lib/supabase'
import { Button, FormModal, TextField, toast } from '../components/ui'

const PHRASE = 'Konto endgültig löschen'
const plain = (s: string) => s.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase()

/** Das eigene Konto endgültig löschen: Satz von Hand eintippen und Passwort eingeben. Die frische Anmeldung prüft auch der Server. */
export function DeleteAccount({ onClose }: { onClose: () => void }) {
  const { me, isClub } = useMe()
  const { ops } = useSync()
  const [password, setPassword] = useState('')
  const [phrase, setPhrase] = useState('')
  const colonies = useLoad(async () => (await q<unknown[]>(supabase.from('colonies').select('id').eq('owner_id', me.id).limit(1000))).length, [me.id])
  const remove = async () => {
    if (plain(phrase) !== plain(PHRASE)) throw new UserError(`Bitte tippe genau „${PHRASE}“ ein.`)
    await q(supabase.auth.signInWithPassword({ email: me.email, password })).catch((e: { code?: string }) => {
      throw e?.code === 'invalid_credentials' ? new UserError('Das Passwort stimmt nicht.') : e
    })
    await callFunction('admin-members', { action: 'delete_self' })
    await discard(ops.map((o) => o.id)).catch(() => undefined)
    navigate('/', true)
    await forgetAccount(me.id)
    toast('Dein Konto ist gelöscht')
  }
  return (
    <FormModal title="Konto löschen" submit="Endgültig löschen" danger onSave={remove} onClose={onClose}>
      <div>
        <p className="font-bold">Das wird sofort gelöscht:</p>
        <ul className="mt-1 grid list-disc gap-1 pl-5">
          <li>{colonies.data ? `${colonies.data === 1 ? 'dein Volk' : `deine ${colonies.data} Völker`} mit Stockkarten, Ernten und Fotos` : 'Völker, Stockkarten, Ernten und Fotos'}</li>
          <li>Standorte, Bestand, Einkaufsliste, Erinnerungen und Honiglager</li>
          <li>Profil, Kleinanzeigen{isClub && ', Zusagen, Bestellungen und Stimmen im Verein'}</li>
        </ul>
      </div>
      <div>
        <p className="font-bold">Das bleibt ohne deinen Namen stehen:</p>
        <p>Fragen, Antworten, Vorschläge und veröffentlichte Glossarbeiträge.</p>
      </div>
      <p>In den verschlüsselten Sicherungen bleiben deine Daten noch bis zu 90 Tage. Danach verschwinden sie auch dort.</p>
      <div className="grid gap-2 rounded-xl bg-honey-100 p-3">
        <p><b>Vorher sichern:</b> Nachweise über Behandlungen musst du 5 Jahre aufbewahren. Speichere dein Bestandsbuch als PDF, danach ist es weg.</p>
        <Button variant="soft" className="bg-white!" onClick={() => navigate('/voelker/bestandsbuch')}><LuBookOpenCheck className="size-5" /> Zum Bestandsbuch</Button>
      </div>
      {/* Einfügen ist gesperrt, damit der Satz wirklich von Hand kommt */}
      <div onPaste={(e: { preventDefault: () => void }) => e.preventDefault()} onDrop={(e: { preventDefault: () => void }) => e.preventDefault()}>
        <TextField label={`Tippe zur Bestätigung: ${PHRASE}`} autoComplete="off" required value={phrase} onChange={setPhrase} />
      </div>
      <TextField label="Dein Passwort" type="password" autoComplete="current-password" required value={password} onChange={setPassword} />
    </FormModal>
  )
}
