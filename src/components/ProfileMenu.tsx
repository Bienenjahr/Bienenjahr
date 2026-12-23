import { useEffect, useRef, useState } from 'react'
import { LuChartColumn, LuChevronDown, LuLogOut, LuPackage, LuSettings, LuShoppingCart, LuUserRound } from 'react-icons/lu'
import { useAuth, useMe } from '../lib/auth'
import { useLeave } from '../lib/leave'
import { Link, usePath } from '../lib/router'
import { AdminSwitch } from './AdminMode'
import { Avatar, Badge, cx } from './ui'

const ITEMS = [
  { to: '/profil', label: 'Mein Profil', icon: LuUserRound },
  { to: '/profil/bestand', label: 'Mein Bestand', icon: LuPackage },
  { to: '/profil/einkauf', label: 'Einkaufsliste', icon: LuShoppingCart },
  { to: '/profil/einstellungen', label: 'Einstellungen', icon: LuSettings },
  { to: '/statistik', label: 'Statistik', icon: LuChartColumn, beta: true },
]
const ROW = 'flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left font-bold hover:bg-honey-100'

/** Auf jeder Seite oben rechts in der Ecke. Ohne Anmeldung (z. B. im Impressum) entfällt es. */
export const ProfileCorner = () => (useAuth().profile ? <ProfileMenu /> : null)

function ProfileMenu() {
  const { me, canAdmin } = useMe()
  const path = usePath()
  const { busy, leave } = useLeave()
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => setOpen(false), [path])
  useEffect(() => {
    if (!open) return
    const outside = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); button.current?.focus() } }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('keydown', key)
    }
  }, [open])
  return (
    <div ref={box} className="relative">
      <button ref={button} type="button" aria-label="Profil und Einstellungen" aria-expanded={open} onClick={() => setOpen(!open)}
        className="flex min-h-12 items-center gap-0.5 rounded-xl px-1.5 text-honey-100 hover:bg-white/10">
        <span className="relative text-ink">
          {me.avatar_path || me.full_name ? <Avatar path={me.avatar_path} name={me.full_name} className="size-9 text-sm!" />
            : <span className="flex size-9 items-center justify-center rounded-full bg-honey-300"><LuUserRound className="size-5" aria-hidden /></span>}
          {canAdmin && <span className="absolute -bottom-2.5 left-1/2 -translate-x-1/2 rounded-full bg-white px-1.5 text-[0.6875rem] font-extrabold leading-4 ring-1 ring-ink">Admin</span>}
        </span>
        <LuChevronDown className={cx('size-5 transition-transform motion-reduce:transition-none', open && 'rotate-180')} aria-hidden />
      </button>
      {open && (
        <div className="absolute right-0 top-full z-40 mt-1 w-64 rounded-2xl bg-white p-2 text-ink shadow-xl ring-1 ring-honey-200">
          <p className="border-b border-honey-200 px-3 pb-2 pt-1 text-sm text-ink-soft [overflow-wrap:anywhere]">{me.full_name && <b className="block text-base text-ink">{me.full_name}</b>}{me.email}</p>
          <ul className="pt-1">
            <li onClick={() => setOpen(false)}><AdminSwitch className={ROW} /></li>
            {ITEMS.map(({ to, label, icon: Icon, beta }) => (
              <li key={to} onClick={() => setOpen(false)}>
                <Link to={to} current={path === to} className={cx(ROW, path === to && 'bg-honey-100')}><Icon className="size-5 shrink-0" aria-hidden /> {label}{beta && <Badge tone="hive">Beta</Badge>}</Link>
              </li>
            ))}
            <li className="mt-1 border-t border-honey-200 pt-1">
              <button type="button" disabled={busy} onClick={() => { setOpen(false); leave() }} className={ROW}><LuLogOut className="size-5 shrink-0" aria-hidden /> Abmelden</button>
            </li>
          </ul>
        </div>
      )}
    </div>
  )
}
