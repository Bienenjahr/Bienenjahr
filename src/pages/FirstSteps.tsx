import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { LuCheck } from 'react-icons/lu'
import { useMe } from '../lib/auth'
import { enablePush, pushState } from '../lib/push'
import type { PushState } from '../lib/push'
import { navigate } from '../lib/router'
import { Button, Card, cx, toast, useAction } from '../components/ui'
import { RequestButton } from './Pay'

const KEY = 'erste-schritte-aus'

/** Wegweiser auf der Startseite, bis alles eingerichtet ist oder jemand ihn ausblendet */
export function FirstSteps({ colonies }: { colonies: number }) {
  const { me, isClub, role } = useMe()
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(KEY) === me.id } catch { return false } })
  const [push, setPush] = useState<PushState | null>(null)
  const { busy, run } = useAction()
  const look = () => pushState().then(setPush).catch(() => setPush('unsupported'))
  useEffect(() => { look() }, [])
  if (hidden || !push) return null

  const missing = [!me.federal_state && 'Bundesland', isClub && !me.membership_number && 'Mitgliedsnummer'].filter(Boolean)
  const steps: { key: string; title: string; done: boolean; body: ReactNode }[] = [
    { key: 'profil', title: 'Profil ausfüllen', done: !missing.length, body: (
      <>
        <p className="text-ink-soft">Es fehlt noch: {missing.join(' und ')}.{!me.vet_office_number && ' Deine Nummer vom Veterinäramt brauchst du fürs Bestandsbuch. Du kannst sie auch später nachtragen.'}</p>
        <Button full onClick={() => navigate('/profil')}>Profil öffnen</Button>
      </>
    ) },
    ...(role === 'global_admin' || role === 'unlimited' ? [] : [{ key: 'verein', title: 'Zugang zu deinem Verein anfragen', done: isClub, body: (
      <>
        <p className="text-ink-soft">Danach siehst du Termine, Nachrichten und Sammelbestellungen. Ein Admin deines Vereins schaltet dich frei.</p>
        <RequestButton kind="club" />
      </>
    ) }]),
    { key: 'volk', title: 'Erstes Volk anlegen', done: colonies > 0, body: <Button full variant="soft" onClick={() => navigate('/voelker')}>Zu den Völkern</Button> },
    ...(push === 'unsupported' ? [] : [{ key: 'push', title: 'Mitteilungen einschalten', done: push === 'on', body: (
      push === 'off' ? (
        <>
          <p className="text-ink-soft">Dann erinnert dich die App auch, wenn sie geschlossen ist.</p>
          <Button full variant="soft" busy={busy} onClick={() => run(async () => { await enablePush(); toast('Mitteilungen auf diesem Gerät eingeschaltet') }).then(look)}>Einschalten</Button>
        </>
      ) : <p className="text-ink-soft">{push === 'install' ? 'Lege die App zuerst auf deinen Home-Bildschirm: in Safari auf „Teilen“ tippen, dann „Zum Home-Bildschirm“. Öffne sie danach von dort.' : 'Du hast Mitteilungen blockiert. Erlaube sie in den Einstellungen deines Handys und öffne die App neu.'}</p>
    ) }]),
  ]
  const done = steps.filter((s) => s.done).length
  if (done === steps.length) return null
  const next = steps.findIndex((s) => !s.done)
  const hide = () => { setHidden(true); try { localStorage.setItem(KEY, me.id) } catch { /* gilt dann nur bis zum Neuladen */ } }
  return (
    <Card className="ring-2! ring-honey-400!">
      <div className="flex items-start justify-between gap-3">
        <div><h2 className="text-2xl font-extrabold">Erste Schritte</h2><p className="text-ink-soft">{done} von {steps.length} erledigt</p></div>
        <Button variant="ghost" className="-mr-2 -mt-1" onClick={hide}>Ausblenden</Button>
      </div>
      <ol className="mt-2">
        {steps.map((s, i) => (
          <li key={s.key} className="flex gap-3 border-t border-honey-200 py-3">
            <span className={cx('flex size-8 shrink-0 items-center justify-center rounded-full font-extrabold', s.done ? 'bg-leaf text-white' : i === next ? 'bg-honey-400' : 'bg-honey-100')}>{s.done ? <LuCheck className="size-5" aria-label="Erledigt" /> : i + 1}</span>
            <div className="min-w-0 flex-1">
              <h3 className={cx('text-lg font-extrabold leading-8', s.done && 'text-ink-soft')}>{s.title}</h3>
              {!s.done && <div className="mt-1 grid gap-3">{s.body}</div>}
            </div>
          </li>
        ))}
      </ol>
    </Card>
  )
}
