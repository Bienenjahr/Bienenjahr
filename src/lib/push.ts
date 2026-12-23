import { supabase } from './supabase'
import { q } from './data'
import { UserError } from './format'
import { navigate } from './router'

export type PushState = 'on' | 'off' | 'denied' | 'install' | 'unsupported'
export const REFRESH = 'mitteilungen-neu'

const KEY = import.meta.env.VITE_VAPID_PUBLIC_KEY
const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
const isApple = /iphone|ipad/i.test(navigator.userAgent) || (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1)

export function initPush() {
  if (!('serviceWorker' in navigator)) return
  navigator.serviceWorker.register('/sw.js').catch((e) => console.error(e))
  // Die schon geladenen Dateien fürs Starten ohne Empfang vormerken
  navigator.serviceWorker.ready.then((reg) => {
    const loaded = performance.getEntriesByType('resource').map((r) => new URL(r.name)).filter((u) => u.origin === location.origin && u.pathname.startsWith('/assets/')).map((u) => u.pathname)
    reg.active?.postMessage({ type: 'keep', urls: ['/', '/logo.png', ...new Set(loaded)] })
  })
  navigator.serviceWorker.addEventListener('message', (e) => {
    window.dispatchEvent(new Event(REFRESH))
    if (e.data?.type === 'open' && typeof e.data.path === 'string' && /^\/(?![/\\])/.test(e.data.path)) navigate(e.data.path)
  })
}

const current = async () => (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription() ?? null

export async function pushState(): Promise<PushState> {
  // Auf dem iPhone gibt es Push nur, wenn die App auf dem Home-Bildschirm liegt.
  if (!supported) return isApple ? 'install' : 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  const sub = Notification.permission === 'granted' ? await current() : null
  if (!sub) return 'off'
  const known = await q<unknown[]>(supabase.from('push_subscriptions').select('id').eq('endpoint', sub.endpoint))
  return known.length ? 'on' : 'off'
}

export async function enablePush() {
  if (!KEY) throw new UserError('Push ist für diese App noch nicht eingerichtet.')
  // Die Frage nach der Erlaubnis muss direkt auf das Antippen folgen.
  if ((await Notification.requestPermission()) !== 'granted') throw new UserError('Ohne deine Erlaubnis können wir dir nichts aufs Gerät schicken.')
  const reg = await navigator.serviceWorker.ready
  await (await reg.pushManager.getSubscription())?.unsubscribe()
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: KEY })
  const { keys } = sub.toJSON()
  await q(supabase.rpc('save_push_subscription', { _endpoint: sub.endpoint, _p256dh: keys!.p256dh, _auth: keys!.auth }))
}

export async function disablePush() {
  const sub = supported ? await current() : null
  if (!sub) return
  await q(supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint))
  await sub.unsubscribe()
}

/** Beim Abmelden bekommt das Gerät keine Mitteilungen dieses Mitglieds mehr */
export async function signOut() {
  await disablePush().catch(() => undefined)
  await q(supabase.auth.signOut().then(({ error }: { error: unknown }) => ({ data: null, error })))
}
