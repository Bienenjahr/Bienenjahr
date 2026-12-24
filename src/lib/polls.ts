import { q } from './data'
import { isoDay } from './format'
import { supabase } from './supabase'
import type { News, PollResult } from './types'

export const pollResults = (ids: string[]) => q<PollResult[]>(supabase.rpc('poll_results', { _ids: ids }))
export const pollResult = async (id: string): Promise<PollResult | null> => (await pollResults([id]))[0] ?? null

/** Laufende Abstimmungen des Vereins, bei denen die eigene Stimme noch fehlt */
export async function openPolls(clubId: string): Promise<News[]> {
  const list = (await q<News[]>(supabase.from('news').select('*').eq('club_id', clubId).or(`valid_until.is.null,valid_until.gte.${isoDay()}`).order('created_at', { ascending: false }).limit(50))).filter((n) => n.poll)
  if (!list.length) return []
  const missing = new Set((await pollResults(list.map((n) => n.id))).filter((r) => r.can_vote && !r.mine).map((r) => r.news_id))
  return list.filter((n) => missing.has(n.id)).slice(0, 3)
}
