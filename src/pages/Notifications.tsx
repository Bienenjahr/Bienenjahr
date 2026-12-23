import { useEffect, useState } from 'react'
import { LuBell, LuBellRing } from 'react-icons/lu'
import { useMe } from '../lib/auth'
import { q, useLoad } from '../lib/data'
import { fmtDateTime } from '../lib/format'
import { disablePush, enablePush, pushState, REFRESH } from '../lib/push'
import type { PushState } from '../lib/push'
import { Link, navigate } from '../lib/router'
import { supabase } from '../lib/supabase'
import type { Notice } from '../lib/types'
import { Button, Card, cx, Empty, Loaded, toast, useAction } from '../components/ui'
import { Page } from '../components/Layout'

const TEXT: Record<PushState, string> = {
  on: 'Dieses Gerät bekommt Mitteilungen, auch wenn die App geschlossen ist.',
  off: 'Schalte sie ein, dann meldet sich die App wie jede andere auf deinem Handy.',
  denied: 'Du hast Mitteilungen für diese App blockiert. Erlaube sie in den Einstellungen deines Geräts oder Browsers und öffne die App neu.',
  install: 'Lege die App zuerst auf deinen Home-Bildschirm: In Safari auf „Teilen“ tippen, dann „Zum Home-Bildschirm“. Öffne sie dort und schalte die Mitteilungen ein.',
  unsupported: 'Dieser Browser kann keine Mitteilungen empfangen. Du findest sie immer hier in der App.',
}

export function PushCard() {
  const [state, setState] = useState<PushState | null>(null)
  const { busy, run } = useAction()
  const refresh = () => pushState().then(setState).catch(() => setState('off'))
  useEffect(() => { refresh() }, [])
  if (!state) return null
  const toggle = () => run(async () => {
    if (state === 'on') await disablePush()
    else await enablePush()
    toast(state === 'on' ? 'Mitteilungen auf diesem Gerät ausgeschaltet' : 'Mitteilungen auf diesem Gerät eingeschaltet')
  }).then(refresh)
  return (
    <Card className="flex flex-wrap items-center gap-4">
      <LuBellRing className="size-8 shrink-0 text-honey-500" aria-hidden />
      <div className="min-w-0 flex-1 basis-52">
        <h2 className="text-lg font-extrabold">Mitteilungen auf diesem Gerät</h2>
        <p className="text-ink-soft">{TEXT[state]}</p>
      </div>
      {(state === 'on' || state === 'off') && <Button variant={state === 'on' ? 'soft' : 'primary'} busy={busy} onClick={toggle}>{state === 'on' ? 'Ausschalten' : 'Einschalten'}</Button>}
    </Card>
  )
}

export function Notifications() {
  const { me, isClub } = useMe()
  const state = useLoad(() => q<Notice[]>(supabase.from('notifications').select('*').eq('user_id', me.id).order('created_at', { ascending: false }).limit(50)), [me.id])
  const { reload } = state
  const { busy, run } = useAction()
  useEffect(() => {
    window.addEventListener(REFRESH, reload)
    return () => window.removeEventListener(REFRESH, reload)
  }, [reload])
  const open = async (n: Notice) => {
    if (!n.read_at) await run(() => q(supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', n.id)))
    window.dispatchEvent(new Event(REFRESH))
    navigate(n.path)
  }
  const readAll = () => run(async () => {
    await q(supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('user_id', me.id).is('read_at', null))
    window.dispatchEvent(new Event(REFRESH))
  })
  return (
    <Page title="Mitteilungen" back={{ to: '/', label: 'Start' }}>
      <Link to="/profil/einstellungen" className="inline-flex min-h-12 items-center font-bold underline decoration-honey-500 decoration-2 underline-offset-4">Einstellungen für Benachrichtigungen</Link>
      <Loaded state={state} text="Mitteilungen werden geladen …">
        {(list) => list.length ? (
          <>
            {list.some((n) => !n.read_at) && <Button variant="soft" busy={busy} onClick={readAll}>Alle als gelesen markieren</Button>}
            <ul className="grid gap-3">
              {list.map((n) => (
                <li key={n.id}>
                  <button type="button" onClick={() => open(n)}
                    className={cx('flex w-full gap-3 rounded-2xl p-4 text-left ring-1 ring-honey-200 hover:ring-2 hover:ring-honey-500', n.read_at ? 'bg-white' : 'bg-honey-100')}>
                    <LuBell className={cx('mt-0.5 size-6 shrink-0', n.read_at ? 'text-ink-soft' : 'text-honey-700')} aria-hidden />
                    <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                      <span className="block text-lg font-extrabold leading-snug">{n.title}{!n.read_at && <span className="sr-only"> (ungelesen)</span>}</span>
                      <span className="block">{n.body}</span>
                      <span className="mt-1 block text-sm text-ink-soft">{fmtDateTime(n.created_at)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : <Empty title="Keine Mitteilungen" text={isClub ? 'Nachrichten, Termine, Sammelbestellungen, Fragen und Antworten landen hier.' : 'Antworten auf deine Fragen und neue Fragen anderer landen hier.'} />}
      </Loaded>
    </Page>
  )
}
