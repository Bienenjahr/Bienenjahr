import { q, useLoad } from './data'
import { cached, forgetCache } from './offline'
import { supabase } from './supabase'

/** out: jemand arbeitet an meinen Völkern mit. in: ich arbeite an den Völkern von jemandem mit. */
export interface Share { id: string; direction: 'in' | 'out'; accepted: boolean; user_id: string | null; name: string | null; email: string; show_sites: boolean }
export const shareName = (s: Pick<Share, 'name' | 'email'>) => s.name || s.email

const KEY = 'verbundene-konten'
export async function loadShares(): Promise<Share[]> {
  const list = await cached('shares', () => q<Share[]>(supabase.rpc('my_shares')))
  // Endet eine Verbindung oder die Freigabe der Standorte, sollen auch die Kopien auf diesem Gerät verschwinden.
  try {
    const owners = list.filter((s) => s.direction === 'in' && s.accepted).flatMap((s) => (s.show_sites ? [s.user_id!, `${s.user_id}/standorte`] : [s.user_id!]))
    const before: string[] = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    localStorage.setItem(KEY, JSON.stringify(owners))
    if (before.some((id) => !owners.includes(id))) await forgetCache()
  } catch { /* ohne Speicher gibt es auch keine Kopien */ }
  return list
}
export const useShares = () => useLoad(loadShares, [])

/** Wessen Völker unter „Völker“ gerade zu sehen sind, null = die eigenen. Bleibt beim Wechsel zwischen den Seiten erhalten. */
export const viewing: { current: string | null } = { current: null }
