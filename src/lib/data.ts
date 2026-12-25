import type { Role } from './types'
import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'
import { errorText, UserError } from './format'
import { discard, pendingPhoto, saveOrQueue } from './offline'

/** Wartet auf eine Supabase-Abfrage und wirft bei Fehlern */
export async function q<T = any>(query: PromiseLike<{ data: any; error: any }>): Promise<T> {
  const { data, error } = await query
  if (error) throw error
  return data as T
}

/** Ruft eine Edge Function auf und reicht deren Fehlercode weiter */
export async function callFunction<T = any>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(name, { body })
  if (error) {
    const details = await (error as any).context?.json?.().catch(() => null)
    throw details?.error ? { message: details.error } : error
  }
  return data as T
}

export function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean }>({ data: null, error: null, loading: true })
  const run = useRef(0)
  const reload = useCallback(async () => {
    const id = ++run.current
    setState((s) => ({ ...s, error: null, loading: true }))
    try {
      const data = await load()
      if (id === run.current) setState({ data, error: null, loading: false })
    } catch (e) {
      if (id === run.current) setState((s) => ({ ...s, error: errorText(e), loading: false }))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  useEffect(() => {
    setState({ data: null, error: null, loading: true })
    reload()
    return () => { run.current++ }
  }, [reload])
  return { ...state, reload }
}

/** Verkleinert Fotos vor dem Hochladen (spart Datenvolumen am Bienenstand) */
async function shrink(file: File, max: number): Promise<Blob> {
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw new UserError('Dieses Bildformat wird nicht unterstützt. Bitte nimm ein JPG oder PNG.')
  }
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  return new Promise((ok, fail) =>
    canvas.toBlob((b) => (b ? ok(b) : fail(new UserError('Das Bild konnte nicht verarbeitet werden.'))), 'image/jpeg', 0.85),
  )
}

export type Bucket = 'avatars' | 'hive-photos' | 'contact-photos' | 'glossary' | 'ads'

export async function uploadImage(bucket: Bucket, userId: string, file: File, max = 1600) {
  const path = `${userId}/${crypto.randomUUID()}.jpg`
  const blob = await shrink(file, max)
  // Fotos aus der Stockkarte dürfen auf Empfang warten, alle anderen werden sofort gebraucht
  if (bucket === 'hive-photos') await saveOrQueue([{ id: `foto-${path}`, kind: 'photo', bucket, path, blob, label: 'Foto' }])
  else await q(supabase.storage.from(bucket).upload(path, blob, { contentType: 'image/jpeg' }))
  return path
}

/** Aufräumen darf den eigentlichen Vorgang nie scheitern lassen */
export async function removeImages(bucket: Bucket, paths: string[]) {
  if (!paths.length) return
  await discard(paths.filter((p) => pendingPhoto(p)).map((p) => `foto-${p}`)).catch(() => undefined)
  await supabase.storage.from(bucket).remove(paths).catch(() => undefined)
}

const urls = new Map<string, { url: string; until: number }>()
export function useImageUrl(bucket: Bucket, path: string | null) {
  const key = `${bucket}/${path}`
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    const hit = urls.get(key)
    const waiting = path ? pendingPhoto(path) : undefined
    if (!path) setUrl(null)
    else if (waiting) {
      const local = URL.createObjectURL(waiting)
      setUrl(local)
      return () => URL.revokeObjectURL(local)
    }
    else if (hit && hit.until > Date.now()) setUrl(hit.url)
    else
      supabase.storage.from(bucket).createSignedUrl(path, 3600).then(({ data }: { data: { signedUrl: string } | null }) => {
        if (!data) return
        urls.set(key, { url: data.signedUrl, until: Date.now() + 50 * 60_000 })
        if (live) setUrl(data.signedUrl)
      })
    return () => { live = false }
  }, [bucket, key, path])
  return url
}

/** Namen für den Bereich Info; gelöschte Mitglieder erscheinen anonym */
export async function authorNames(ids: (string | null)[]) {
  const unique = [...new Set(ids.filter(Boolean))]
  const rows = unique.length ? await q<{ id: string; full_name: string }[]>(supabase.rpc('author_names', { _ids: unique })) : []
  const map = new Map(rows.map((r) => [r.id, r.full_name]))
  return (id: string | null) => (id ? map.get(id) || 'Mitglied ohne Namen' : 'Ehemaliges Mitglied')
}

/** Kennzeichnet Admins neben ihrem Namen. Nur Zusatz: Schlägt es fehl, erscheinen die Namen ohne Kennzeichnung. */
export async function adminTags(ids: (string | null)[]): Promise<(id: string | null) => Role | null> {
  const unique = [...new Set(ids.filter(Boolean))]
  const rows = unique.length ? await q<{ id: string; role: Role }[]>(supabase.rpc('admin_tags', { _ids: unique })).catch(() => []) : []
  const map = new Map(rows.map((r) => [r.id, r.role]))
  return (id) => (id && map.get(id)) || null
}
