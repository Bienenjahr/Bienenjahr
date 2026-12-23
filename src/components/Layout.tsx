import { createContext, useContext, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { LuArrowLeft, LuBell, LuBoxes, LuCalendarDays, LuCircleHelp, LuHouse, LuInfinity, LuShieldCheck, LuUsers } from 'react-icons/lu'
import { TIERS } from '../lib/types'
import { useMe } from '../lib/auth'
import { AdminBar } from './AdminMode'
import { UpdateBar } from './UpdateBar'
import { APP_NAME, LOGO_URL } from '../lib/brand'
import { q } from '../lib/data'
import { REFRESH } from '../lib/push'
import { supabase } from '../lib/supabase'
import { prefetch } from '../lib/colonies'
import { Link, usePath } from '../lib/router'
import { SyncBar } from './SyncBar'
import { ProfileCorner } from './ProfileMenu'
import { cx } from './ui'

const Unread = createContext(0)

/** Zahl der ungelesenen Mitteilungen; aktualisiert sich beim Seitenwechsel, bei Push und beim Zurückkehren in die App */
function useUnread(userId: string, path: string) {
  const [count, setCount] = useState(0)
  useEffect(() => {
    let live = true
    const load = () => {
      if (document.visibilityState === 'hidden') return
      q<unknown[]>(supabase.from('notifications').select('id').eq('user_id', userId).is('read_at', null).limit(100))
        .then((rows) => { if (live) setCount(rows.length) }).catch(() => undefined)
    }
    load()
    window.addEventListener(REFRESH, load)
    document.addEventListener('visibilitychange', load)
    return () => {
      live = false
      window.removeEventListener(REFRESH, load)
      document.removeEventListener('visibilitychange', load)
    }
  }, [userId, path])
  return count
}
const Count = ({ n, className }: { n: number; className?: string }) => n > 0
  ? <span className={cx('flex h-5 min-w-5 items-center justify-center rounded-full bg-alarm px-1 text-xs font-extrabold text-white', className)}>{n > 9 ? '9+' : n}</span> : null

/** Glocke in der Kopfzeile auf dem Handy; am Computer steht sie im Seitenmenü */
export function Bell() {
  const n = useContext(Unread)
  return (
    <Link to="/mitteilungen" label={n ? `Mitteilungen, ${n} ungelesen` : 'Mitteilungen'} className="relative flex size-12 items-center justify-center rounded-xl text-honey-100 hover:bg-white/10 md:hidden">
      <LuBell className="size-7" aria-hidden /><Count n={n} className="absolute right-0.5 top-0.5" />
    </Link>
  )
}

export function Layout({ children }: { children: ReactNode }) {
  const path = usePath()
  const { me, isAdmin, isClub, role, club } = useMe()
  const unread = useUnread(me.id, path)
  useEffect(() => { prefetch(me.id).catch(() => undefined) }, [me.id])
  // Menüpunkte ohne Berechtigung erscheinen gar nicht. Den eigentlichen Schutz übernimmt RLS.
  const items = [
    { to: '/', label: 'Start', icon: LuHouse, show: true },
    { to: '/mitteilungen', label: 'Mitteilungen', icon: LuBell, show: true, desktop: true },
    { to: '/voelker', label: 'Völker', icon: LuBoxes, show: true },
    { to: '/verein', label: 'Verein', icon: LuCalendarDays, show: isClub },
    { to: '/test', label: TIERS ? 'Stufen' : 'Zugang', icon: TIERS ? LuInfinity : LuUsers, show: !isClub && role !== 'global_admin' },
    { to: '/hilfe', label: 'Hilfe', icon: LuCircleHelp, show: true },
    { to: '/verwaltung', label: 'Verwaltung', icon: LuShieldCheck, show: isAdmin },
  ].filter((i) => i.show)
  return (
    <div className="min-h-dvh md:pl-60">
      <nav aria-label="Hauptmenü"
        className="on-dark fixed inset-x-0 bottom-0 z-30 flex bg-ink pb-[env(safe-area-inset-bottom)] md:inset-y-0 md:right-auto md:w-60 md:flex-col md:gap-1 md:p-3">
        <div className="hidden items-center flex-col gap-1 pb-5 pt-3 text-center text-lg font-extrabold leading-tight text-honey-400 md:flex"><Logo className="size-32" /> {club?.name ?? APP_NAME}</div>
        {items.map(({ to, label, icon: Icon, desktop }) => {
          const active = to === '/' ? path === '/' : path.startsWith(to)
          return (
            <Link key={to} to={to} current={active}
              className={cx(
                desktop ? 'max-md:hidden' : 'max-md:flex', 'md:flex min-h-16 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 text-xs font-bold md:min-h-12 md:flex-none md:flex-row md:justify-start md:gap-3 md:rounded-xl md:px-3 md:text-base',
                active ? 'text-honey-400 md:bg-honey-400 md:text-ink' : 'text-honey-100 hover:bg-white/10',
              )}>
              <span className={cx('relative rounded-full px-3 py-1 md:p-0', active && 'bg-honey-400 text-ink md:bg-transparent')}><Icon className="size-6" aria-hidden />{to === '/' && unread > 0 && <span className="absolute right-1.5 top-0 size-3 rounded-full bg-alarm ring-2 ring-ink md:hidden"><span className="sr-only">Ungelesene Mitteilungen</span></span>}</span>
              {label}
              {desktop && <Count n={unread} className="ml-auto" />}
            </Link>
          )
        })}
      </nav>
      <Unread.Provider value={unread}>{children}</Unread.Provider>
    </div>
  )
}

/** Das Logo hat denselben Grünton wie Kopfzeile und Menü und geht nahtlos in sie über */
export const Logo = ({ className }: { className?: string }) => <img src={LOGO_URL} alt="" className={className} />

export function Page({ title, logo, back, action, children }: { title: string; logo?: boolean; back?: { to: string; label: string }; action?: ReactNode; children: ReactNode }) {
  return (
    <>
      <header className="on-dark bg-ink text-honey-400 pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex max-w-5xl items-start gap-2 px-4 pb-4 pt-3 md:px-8 md:pt-6">
          <div className="min-w-0 flex-1">
            {back && (
              <Link to={back.to} className="-ml-2 inline-flex min-h-12 items-center gap-2 rounded-xl px-2 font-bold text-honey-100 hover:bg-white/10">
                <LuArrowLeft className="size-5" aria-hidden /> {back.label}
              </Link>
            )}
            <div className="flex min-h-12 flex-wrap items-center gap-x-4 gap-y-2">
              {logo && <Logo className="-ml-1 size-20 md:hidden" />}
              <h1 className={cx('min-w-0 text-3xl font-black leading-tight [overflow-wrap:anywhere]', logo ? 'flex-1' : 'flex-auto')}>{title}</h1>
              {!logo && action}
            </div>
          </div>
          <div className="-mr-1.5 flex shrink-0 items-center">{logo && action}<ProfileCorner /></div>
        </div>
      </header>
      <UpdateBar /><AdminBar />
      <SyncBar />
      <main className="mx-auto grid max-w-5xl grid-cols-[minmax(0,1fr)] gap-5 px-4 pb-32 pt-5 md:px-8 md:pb-12">{children}</main>
    </>
  )
}
