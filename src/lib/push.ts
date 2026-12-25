import { supabase } from './supabase'
import { q } from './data'
import { UserError } from './format'
import { isNetworkError } from './offline'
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

// Merkt sich je Konto, dass dieses Gerät Mitteilungen bekommen soll. Abmelden löscht das nicht: Nach dem nächsten Anmelden geht es von selbst weiter.
const wish = (id: string) => `mitteilungen-an:${id}`
const wants = (id: string) => { try { return localStorage.getItem(wish(id)) !== null } catch { return false } }
const setWish = (id: string, on: boolean) => { try { if (on) localStorage.setItem(wish(id), '1'); else localStorage.removeItem(wish(id)) } catch { /* dann muss man es selbst wieder einschalten */ } }
const userId = async (): Promise<string> => (await supabase.auth.getSession()).data.session?.user.id ?? ''

async function register() {
  const reg = await navigator.serviceWorker.ready
  await (await reg.pushManager.getSubscription())?.unsubscribe()
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: KEY })
  const { keys } = sub.toJSON()
  await q(supabase.rpc('save_push_subscription', { _endpoint: sub.endpoint, _p256dh: keys!.p256dh, _auth: keys!.auth }))
}

let running: Promise<PushState> | null = null
/** Prüft, ob dieses Gerät angemeldet ist, und meldet es wieder an, falls die Verbindung verloren ging */
export function pushState(): Promise<PushState> {
  running ??= look().finally(() => { running = null })
  return running
}
async function look(): Promise<PushState> {
  // Auf dem iPhone gibt es Push nur, wenn die App auf dem Home-Bildschirm liegt.
  if (!supported) return isApple ? 'install' : 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  if (Notification.permission !== 'granted') return 'off'
  const id = await userId()
  if (!id) return 'off'
  try {
    const sub = await current()
    if (sub && (await q<unknown[]>(supabase.from('push_subscriptions').select('id').eq('endpoint', sub.endpoint))).length) { setWish(id, true); return 'on' }
    if (!wants(id) || !KEY) return 'off'
    await register()
    return 'on'
  } catch (e) {
    // Ohne Empfang nicht erneut fragen. Beim nächsten Öffnen wird wieder geprüft.
    if (wants(id) && (!navigator.onLine || isNetworkError(e))) return 'on'
    throw e
  }
}

export async function enablePush() {
  if (!KEY) throw new UserError('Push ist für diese App noch nicht eingerichtet.')
  // Die Frage nach der Erlaubnis muss direkt auf das Antippen folgen.
  if ((await Notification.requestPermission()) !== 'granted') throw new UserError('Ohne deine Erlaubnis können wir dir nichts aufs Gerät schicken.')
  await register()
  setWish(await userId(), true)
}

export async function disablePush() {
  setWish(await userId(), false)
  await detach()
}

async function detach() {
  const sub = supported ? await current() : null
  if (!sub) return
  await q(supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint))
  await sub.unsubscribe()
}

/** Abgemeldet bekommt das Gerät keine Mitteilungen dieses Mitglieds mehr. Andere Geräte bleiben angemeldet. */
export async function signOut() {
  await detach().catch(() => undefined)
  await q(supabase.auth.signOut({ scope: 'local' }).then(({ error }: { error: unknown }) => ({ data: null, error })))
}

/** Nach dem Löschen des Kontos: Auf diesem Gerät bleibt nichts davon zurück. Der Server kennt das Konto schon nicht mehr. */
export async function forgetAccount(id: string) {
  setWish(id, false)
  if (supported) await current().then((sub) => sub?.unsubscribe()).catch(() => undefined)
  await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined)
}
