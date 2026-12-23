import { q } from './data'
import { cached } from './offline'
import { supabase } from './supabase'

export type Block = { type: 'text'; text: string } | { type: 'bild'; path: string; caption: string }
export interface Entry { id: string; title: string; blocks: Block[]; author_id: string | null; editor_id: string | null; created_at: string; updated_at: string }
/** Eine eingereichte Fassung. Mit entry_id ändert sie einen bestehenden Beitrag. */
export interface Draft {
  id: string; entry_id: string | null; author_id: string; title: string; blocks: Block[]; status: 'pending' | 'rejected' | 'approved'
  review_note: string | null; base_at: string | null; created_at: string; updated_at: string
}
export const loadEntries = () => cached('glossar', () => q<Entry[]>(supabase.from('glossary_entries').select('*').order('title').limit(1000)))
/** Offene Entwürfe: die eigenen, für Global Admins alle */
export const openDrafts = () => q<Draft[]>(supabase.from('glossary_drafts').select('*').in('status', ['pending', 'rejected']).order('created_at').limit(200))
export const images = (blocks: Block[]) => blocks.flatMap((b) => (b.type === 'bild' ? [b.path] : []))
export const plain = (blocks: Block[]) => blocks.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join(' ').replace(/\s+/g, ' ')
/** Anfangsbuchstabe fürs Register: Ä steht bei A, Ziffern und Zeichen unter # */
export const letter = (title: string) => { const c = title.trim().normalize('NFD')[0]?.toUpperCase() ?? ''; return /[A-Z]/.test(c) ? c : '#' }
