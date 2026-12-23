// Arbeiten ohne Empfang: gelesene Daten bleiben auf dem Gerät, neue Einträge warten in einer Warteschlange.
import { useEffect, useSyncExternalStore } from 'react'
import { errorText } from './format'
import { kvAll, kvDelete, kvDeleteAll, kvGet, kvSet } from './store'
import { supabase } from './supabase'
import type { SaleArgs } from './honey'

interface Base { id: string; userId: string; at: string; label: string; error?: string }
export type Op = Base & (
  | { kind: 'inspections'; rows: Record<string, any>[]; adjust: boolean }
  | { kind: 'insert'; table: 'honey_harvests' | 'reminders' | 'mite_counts' | 'queen_changes' | 'brood_traps' | 'mite_treatments' | 'honey_lots'; rows: Record<string, any>[] }
  | { kind: 'update'; table: 'reminders' | 'colonies'; key: string; values: Record<string, any> }
  | { kind: 'sale'; args: SaleArgs }
  | { kind: 'photo'; bucket: string; path: string; blob: Blob }
)
type NewOp = Op extends infer O ? (O extends Op ? Omit<O, 'userId' | 'at' | 'error'> : never) : never

interface Sync { offline: boolean; ops: Op[]; syncing: boolean }
let state: Sync = { offline: !navigator.onLine, ops: [], syncing: false }
let user = ''
/** true, solange die App mit dem gespeicherten Konto läuft, weil die Anmeldung ohne Netz nicht erneuert werden konnte */
let savedSession = false
const listeners = new Set<() => void>()
const set = (part: Partial<Sync>) => { state = { ...state, ...part }; listeners.forEach((l) => l()) }
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }
export const useSync = () => useSyncExternalStore(subscribe, () => state)

const SYNCED = 'eintraege-uebertragen'
/** Lädt eine Ansicht neu, sobald wartende Einträge übertragen sind oder der Empfang zurück ist */
export function useOnSynced(reload: () => void) {
  useEffect(() => {
    window.addEventListener(SYNCED, reload)
    return () => window.removeEventListener(SYNCED, reload)
  }, [reload])
}

export function isNetworkError(e: unknown) {
  const err = (e ?? {}) as { message?: string; name?: string }
  return !navigator.onLine || /failed to fetch|networkerror|load failed|network request|fetch failed|zeitüberschreitung/i.test(`${err.name} ${err.message}`)
}
const timeout = <T>(work: PromiseLike<T>, ms: number) =>
  Promise.race([work, new Promise<never>((_, no) => setTimeout(() => no(new Error('Zeitüberschreitung')), ms))])

export function setSyncUser(id: string, saved = false) {
  user = id
  savedSession = saved
  if (id) loadOps().then(flush)
  else set({ ops: [] })
}
const loadOps = async () => {
  const ops = (await kvAll<Op>('outbox/')).filter((o) => o.userId === user)
  set({ ops: ops.sort((a, b) => a.at.localeCompare(b.at)) })
}

/**
 * Liest vom Server und merkt sich das Ergebnis. Ohne Empfang kommt die letzte Fassung vom Gerät,
 * ersatzweise das Ergebnis von "backup".
 */
export async function cached<T>(key: string, load: () => Promise<T>, backup?: () => Promise<T | undefined>): Promise<T> {
  const k = `cache/${user}/${key}`
  const saved = (await kvGet<T>(k).catch(() => undefined)) ?? (await backup?.().catch(() => undefined))
  if (state.offline && saved !== undefined) return saved
  try {
    const data = await (saved === undefined ? load() : timeout(load(), 8000))
    kvSet(k, data).catch(() => undefined)
    if (state.offline && navigator.onLine) set({ offline: false })
    return data
  } catch (e) {
    const lost = isNetworkError(e)
    if (lost) set({ offline: true })
    if (saved !== undefined && (lost || savedSession)) return saved
    throw e
  }
}
/** Löscht alle zwischengespeicherten Ansichten; wartende Einträge bleiben */
export const forgetCache = () => kvDeleteAll('cache/')
export const readCache = <T>(key: string) => kvGet<T>(`cache/${user}/${key}`)

const check = ({ error }: { error: any }) => { if (error) throw error }

/** Jede Aktion darf mehrfach ausgeführt werden, ohne etwas doppelt anzulegen: Kommt die Antwort nicht an, wird sie wiederholt. */
async function execute(op: NewOp | Op) {
  if (op.kind === 'inspections') check(await supabase.rpc('save_inspections', { _rows: op.rows, _adjust: op.adjust }))
  else if (op.kind === 'insert') check(await supabase.from(op.table).upsert(op.rows, { onConflict: 'id', ignoreDuplicates: true }))
  else if (op.kind === 'sale') check(await supabase.rpc('sell_honey', op.args))
  else if (op.kind === 'update') check(await supabase.from(op.table).update(op.values).eq('id', op.key))
  else {
    const { error } = await supabase.storage.from(op.bucket).upload(op.path, op.blob, { contentType: 'image/jpeg' })
    if (error && !/exist|duplicate/i.test(error.message ?? '') && String(error.statusCode) !== '409') throw error
  }
}
/** Ohne gültige Anmeldung würde der Server ablehnen. Dann lieber warten, statt den Eintrag als fehlerhaft zu behandeln. */
async function signedIn() {
  if (state.offline || !navigator.onLine) return false
  try {
    const { data } = await timeout<{ data: { session: { user: { id: string } } | null } }>(supabase.auth.getSession(), 5000)
    return data.session?.user.id === user
  } catch {
    return false
  }
}

let last = 0
async function enqueue(op: NewOp) {
  last = Math.max(Date.now(), last + 1) // behält die Reihenfolge auch innerhalb einer Millisekunde
  await kvSet(`outbox/${op.id}`, { ...op, userId: user, at: new Date(last).toISOString() })
  await loadOps()
}

/** Speichert sofort oder, ohne Empfang, zunächst auf dem Gerät. Fachliche Fehler kommen wie gewohnt zurück. */
export async function saveOrQueue(ops: NewOp[]): Promise<'sent' | 'queued'> {
  let result: 'sent' | 'queued' = 'sent'
  let online = await signedIn()
  for (const op of ops) {
    if (online) {
      try {
        await timeout(execute(op), 12_000)
        continue
      } catch (e) {
        if (!isNetworkError(e)) throw e
        online = false
        set({ offline: true })
      }
    }
    await enqueue(op)
    result = 'queued'
  }
  return result
}
export const QUEUED = 'Auf diesem Gerät gespeichert. Wird übertragen, sobald du Empfang hast.'

/** Überträgt alles, was wartet. Abgelehnte Einträge bleiben mit Begründung stehen, damit nichts still verschwindet. */
export async function flush() {
  if (state.syncing || !user) return
  if (!state.ops.length) return
  set({ syncing: true })
  let sent = 0
  try {
    if (!(await signedIn())) return
    for (const op of state.ops) {
      try {
        await timeout(execute(op), op.kind === 'photo' ? 60_000 : 20_000)
        await kvDelete(`outbox/${op.id}`)
        sent++
      } catch (e) {
        if (isNetworkError(e)) { set({ offline: true }); break }
        await kvSet(`outbox/${op.id}`, { ...op, error: errorText(e) })
      }
    }
  } finally {
    await loadOps()
    set({ syncing: false })
    if (sent) window.dispatchEvent(new Event(SYNCED))
  }
}
export async function retry() {
  if (navigator.onLine) set({ offline: false })
  await flush()
  window.dispatchEvent(new Event(SYNCED))
}
export async function discard(ids: string[]) {
  for (const id of ids) await kvDelete(`outbox/${id}`)
  await loadOps()
}
/** Spielt Änderungen an Völkern ein, die noch auf Empfang warten, damit die Anzeige am Stand sofort stimmt */
export const withPending = <T extends { id: string }>(list: T[], ops: Op[]): T[] => {
  const waiting = ops.filter((o): o is Op & { kind: 'update' } => o.kind === 'update' && o.table === 'colonies' && !o.error)
  return waiting.length ? list.map((c) => waiting.reduce((x, o) => (o.key === c.id ? { ...x, ...o.values } : x), c)) : list
}
export const pendingPhoto = (path: string) => state.ops.find((o): o is Op & { kind: 'photo' } => o.kind === 'photo' && o.path === path)?.blob

window.addEventListener('offline', () => set({ offline: true }))
window.addEventListener('online', retry)
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && (state.ops.length || state.offline)) retry() })
setInterval(() => { if (state.ops.some((o) => !o.error) || state.offline) retry() }, 60_000)
