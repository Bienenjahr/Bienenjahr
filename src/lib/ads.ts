import { q } from './data'
import { fmtNum, isoDay } from './format'
import { supabase } from './supabase'

export interface Ad {
  id: string; owner_id: string; title: string; body: string; category: string
  price_kind: 'fixed' | 'negotiable' | 'free'; price: number | null
  /** club: nur für den Verein der anbietenden Person, app: für alle Angemeldeten */
  scope: 'club' | 'app'
  place: string | null; phone: string | null; email: string | null; photos: string[]
  status: 'active' | 'reserved' | 'sold'; expires_on: string; created_at: string
}
export interface AdReport { ad_id: string; reporter_id: string; reason: string; created_at: string }

export const AD_CATEGORIES = ['Bienen und Königinnen', 'Beuten und Rähmchen', 'Honig und Wachs', 'Geräte', 'Bücher', 'Sonstiges']
export const PRICE_KINDS = { fixed: 'Festpreis', negotiable: 'Verhandlungsbasis', free: 'Zu verschenken' }
export const AD_DAYS = 60

export const expired = (ad: Ad) => ad.expires_on < isoDay()
/** Für andere sichtbar */
export const running = (ad: Ad) => ad.status !== 'sold' && !expired(ad)
export function priceText(ad: Pick<Ad, 'price' | 'price_kind'>) {
  if (ad.price === null) return PRICE_KINDS.free
  return `${Number.isInteger(ad.price) ? fmtNum(ad.price, 0) : new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2 }).format(ad.price)} €`
}

export const loadAds = () => q<Ad[]>(supabase.from('ads').select('*').order('created_at', { ascending: false }).limit(500))
export const loadReports = () => q<AdReport[]>(supabase.from('ad_reports').select('*').order('created_at', { ascending: false }).limit(200))
/** Gemeldete Anzeigen, für die man als Admin zuständig ist. Eigene Meldungen über andere zählen nicht dazu. */
export async function openReports(): Promise<Ad[]> {
  const me = (await supabase.auth.getSession()).data.session?.user.id
  const ids = [...new Set((await loadReports()).filter((r) => r.reporter_id !== me).map((r) => r.ad_id))].slice(0, 20)
  return ids.length ? q<Ad[]>(supabase.from('ads').select('*').in('id', ids)) : []
}
