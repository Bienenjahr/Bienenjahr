import { useState } from 'react'
import type { FormEvent } from 'react'
import { LuCopy, LuMail, LuShare2 } from 'react-icons/lu'
import { useMe } from '../lib/auth'
import { qrCode } from '../lib/qr'
import { Button, Card, TextField, toast } from '../components/ui'

const ORIGIN = window.location.protocol === 'https:' ? window.location.origin : 'https://bienenjahr.bienenjahr.workers.dev'
/** Führt direkt zur Registrierung */
export const INVITE_URL = `${ORIGIN}/registrieren`
const SUBJECT = 'Eine App für deine Imkerei'
const TEXT = 'Hallo,\n\nich nutze für meine Bienen eine App mit Stockkarten, Varroa-Verlauf und Honigernte. Vielleicht ist sie auch etwas für dich.'

function QrCode({ text }: { text: string }) {
  const cells = qrCode(text), size = cells.length + 8 // ringsum vier Felder Rand, sonst erkennt ihn die Kamera schlecht
  const path = cells.flatMap((row, r) => row.flatMap((on, c) => (on ? [`M${c + 4} ${r + 4}h1v1h-1z`] : []))).join('')
  return <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label="QR-Code zur Registrierung" shapeRendering="crispEdges" className="mx-auto w-full max-w-72"><rect width={size} height={size} fill="#fff" /><path d={path} fill="#000" /></svg>
}

/** Reiter „App empfehlen“ im Bereich Info */
export function Recommend() {
  const { me } = useMe()
  const [email, setEmail] = useState('')
  const copy = async () => {
    try { await navigator.clipboard.writeText(INVITE_URL); toast('Link kopiert') } catch { toast('Kopieren hat nicht geklappt. Halte den Link gedrückt und kopiere ihn.', 'error') }
  }
  const share = async () => {
    try { await navigator.share({ title: SUBJECT, text: TEXT, url: INVITE_URL }) } catch { /* abgebrochen */ }
  }
  const send = (e: FormEvent) => {
    e.preventDefault()
    const body = `${TEXT}\n\nHier kannst du dich anmelden:\n${INVITE_URL}\n\nViele Grüße${me.full_name ? `\n${me.full_name}` : ''}`
    window.location.href = `mailto:${encodeURIComponent(email.trim()).replace('%40', '@')}?subject=${encodeURIComponent(SUBJECT)}&body=${encodeURIComponent(body.replace(/\n/g, '\r\n'))}`
  }
  return (
    <>
      <Card className="text-center">
        <h2 className="text-xl font-extrabold">Vom Handy abscannen</h2>
        <p className="mb-3 text-ink-soft">Die andere Person hält die Kamera ihres Handys auf den Code und tippt auf den Link.</p>
        <QrCode text={INVITE_URL} />
      </Card>
      <Card>
        <h2 className="text-xl font-extrabold">Link verschicken</h2>
        <p className="mt-1 select-all [overflow-wrap:anywhere]">{INVITE_URL}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {'share' in navigator && <Button className="flex-1" onClick={share}><LuShare2 className="size-5" /> Teilen</Button>}
          <Button variant="soft" className="flex-1" onClick={copy}><LuCopy className="size-5" /> Kopieren</Button>
        </div>
      </Card>
      <Card>
        <h2 className="mb-3 text-xl font-extrabold">Per E-Mail empfehlen</h2>
        <form className="grid gap-3" onSubmit={send}>
          <TextField label="E-Mail-Adresse" type="email" required hint="Es öffnet sich dein E-Mail-Programm mit einem fertigen Text, den du noch ändern kannst. Die App speichert die Adresse nicht." value={email} onChange={setEmail} />
          <Button type="submit" full><LuMail className="size-5" /> E-Mail schreiben</Button>
        </form>
      </Card>
      <p className="text-ink-soft">Nach der Registrierung sind bis zu 5 Völker möglich. Den Zugang zu einem Verein fragt die Person danach in der App an.</p>
    </>
  )
}
