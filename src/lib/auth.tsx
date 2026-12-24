import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { supabase } from './supabase'
import { q } from './data'
import { errorText } from './format'
import { isNetworkError, setSyncUser } from './offline'
import { pushState } from './push'
import { kvDelete, kvDeleteAll, kvGet, kvSet } from './store'
import { colonyLimit } from './types'
import type { Club, Profile, Role } from './types'

interface AuthState {
  userId: string | null
  profile: Profile | null
  role: Role
  clubs: Club[]
  club: Club | null
  setClub: (id: string) => void
  adminMode: boolean
  setAdminMode: (on: boolean) => void
  loading: boolean
  error: string | null
  refresh: () => Promise<void>
}
interface Account { profile: Profile; role: Role; clubId: string | null; clubs: Club[] }

/** Gibt es auf dem Gerät noch eine Anmeldung, die nur mangels Empfang nicht erneuert werden konnte? */
function hasToken() {
  try { return Object.keys(localStorage).some((k) => /^sb-.+-auth-token$/.test(k)) } catch { return false }
}

const Ctx = createContext<AuthState>(null!)
export const useAuth = () => useContext(Ctx)
export const isAdminRole = (role: Role) => role === 'admin' || role === 'global_admin'
/** Merkt sich, für wen der Admin-Modus an ist. Nur bis die App geschlossen wird, danach ist er wieder aus. */
const MODE = 'adminmodus'
/** Nur innerhalb des angemeldeten Bereichs verwenden */
export function useMe() {
  const { profile, role, clubs, club, setClub, adminMode, setAdminMode, refresh } = useAuth()
  // isAdmin und isGlobal gelten nur bei eingeschaltetem Admin-Modus, canAdmin sagt, ob jemand ihn einschalten darf.
  // clubAdmin gilt immer: Im Bereich Verein legen Admins Termine, Bestellungen, Kontakte und Links auch ohne den Modus an.
  return { me: profile!, clubs, club, setClub, role, canAdmin: isAdminRole(role), isAdmin: adminMode, clubAdmin: isAdminRole(role) && club !== null, isGlobal: adminMode && role === 'global_admin', setAdminMode, isClub: club !== null, limit: colonyLimit(role), refresh }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [userId, setUserId] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  const [account, setAccount] = useState<Account | null>(null)
  const [error, setError] = useState<string | null>(null)

  const [modeFor, setModeFor] = useState(() => { try { return sessionStorage.getItem(MODE) ?? '' } catch { return '' } })

  const decided = useRef(false)
  useEffect(() => {
    let live = true
    // Ohne Empfang mit dem zuletzt gespeicherten Konto starten
    const useSaved = async () => {
      const saved = hasToken() ? await kvGet<Account>('account').catch(() => undefined) : undefined
      if (!live || decided.current) return
      if (saved) {
        setAccount(saved)
        setUserId(saved.profile.id)
        setSyncUser(saved.profile.id, true)
      }
      setReady(true)
    }
    const timer = setTimeout(useSaved, navigator.onLine ? 4000 : 0)
    // Im Callback keine weiteren Supabase-Aufrufe: das kann die Anmeldung blockieren.
    const { data } = supabase.auth.onAuthStateChange((event: string, session: { user: { id: string } } | null) => {
      if (!session && event !== 'SIGNED_OUT' && hasToken()) { useSaved(); return }
      clearTimeout(timer)
      decided.current = Boolean(session)
      if (event === 'SIGNED_OUT') {
        kvDelete('account').catch(() => undefined)
        kvDeleteAll('cache/').catch(() => undefined)
        setModeFor('')
        try { sessionStorage.removeItem(MODE) } catch { /* nichts zu tun */ }
      }
      setSyncUser(session?.user.id ?? '')
      setUserId(session?.user.id ?? null)
      setReady(true)
    })
    return () => { live = false; clearTimeout(timer); data.subscription.unsubscribe() }
  }, [])

  const refresh = useCallback(async (quiet = false) => {
    if (!userId) return
    if (!quiet) setError(null)
    try {
      const [profile, role, clubs] = await Promise.all([
        q<Profile>(supabase.from('profiles').select('*').eq('id', userId).single()),
        q<{ role: Role; club_id: string | null }>(supabase.from('user_roles').select('role, club_id').eq('user_id', userId).single()),
        q<Club[]>(supabase.from('clubs').select('id, name, short').order('name')),
      ])
      const fresh = { profile, role: role.role, clubId: role.club_id, clubs }
      setAccount(fresh)
      kvSet('account', fresh).catch(() => undefined)
    } catch (e) {
      const saved = await kvGet<Account>('account').catch(() => undefined)
      if (saved?.profile.id === userId && (isNetworkError(e) || !decided.current)) setAccount((old: Account | null) => old ?? saved)
      else if (!quiet) setError(errorText(e))
    }
  }, [userId])
  useEffect(() => {
    refresh()
    // Neue Rollen übernehmen, sobald jemand in die App zurückkehrt. Ohne Netz bleibt alles, wie es war.
    const back = () => { if (document.visibilityState === 'visible') refresh(true) }
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [refresh])

  // Gleich nach dem Anmelden die Mitteilungen dieses Geräts wieder einschalten, wenn sie an waren
  const signedIn = account !== null && account.profile.id === userId && account.profile.status === 'active'
  useEffect(() => { if (signedIn) pushState().catch(() => undefined) }, [signedIn, userId])

  // Global Admins wählen, welchen Verein sie gerade ansehen. Alle anderen haben höchstens einen, den die Datenbank vorgibt.
  const [picked, setPicked] = useState(() => { try { return localStorage.getItem('verein') ?? '' } catch { return '' } })
  const setClub = (id: string) => { setPicked(id); try { localStorage.setItem('verein', id) } catch { /* nur Komfort */ } }
  const current = account && account.profile.id === userId ? account : null
  // Der Admin-Modus blendet nur ein und aus. Die Rechte selbst prüft immer die Datenbank anhand der Rolle.
  const setAdminMode = (on: boolean) => {
    setModeFor(on && userId ? userId : '')
    try { if (on && userId) sessionStorage.setItem(MODE, userId); else sessionStorage.removeItem(MODE) } catch { /* gilt dann nur bis zum Neuladen */ }
  }
  const adminMode = Boolean(current && isAdminRole(current.role) && modeFor === userId)
  const clubs = current?.clubs ?? []
  const home = clubs.find((c) => c.id === current?.clubId) ?? null
  const club = current?.role === 'global_admin' ? (adminMode ? null : home) ?? clubs.find((c) => c.id === picked) ?? home ?? clubs[0] ?? null : home
  return (
    <Ctx.Provider
      value={{
        userId,
        profile: current?.profile ?? null,
        role: current?.role ?? 'standard',
        clubs, club, setClub, adminMode, setAdminMode,
        loading: !ready || (!!userId && !current && !error),
        error,
        refresh: () => refresh(),
      }}
    >
      {children}
    </Ctx.Provider>
  )
}
