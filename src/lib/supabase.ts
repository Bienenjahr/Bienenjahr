import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_ANON_KEY
export const isConfigured = Boolean(url && key)

// Links aus Einladungs- und Passwort-Mails erkennen, bevor supabase-js die Adresse aufräumt.
export const cameFromPasswordLink = /type=(recovery|invite)/.test(window.location.hash)
export const linkExpired = /error_code=|error=/.test(window.location.hash)

export const supabase = createClient(url || 'http://localhost:54321', key || 'fehlt')
