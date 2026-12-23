import { LuShieldCheck } from 'react-icons/lu'
import { useAuth, useMe } from '../lib/auth'
import { navigate, usePath } from '../lib/router'
import { Page } from './Layout'
import { Button, cx, Empty, toast } from './ui'

function useSwitch() {
  const { isAdmin, setAdminMode } = useMe()
  const path = usePath()
  return () => {
    setAdminMode(!isAdmin)
    toast(isAdmin ? 'Admin-Modus ist aus' : 'Admin-Modus ist an')
    if (isAdmin && path.startsWith('/verwaltung')) navigate('/')
  }
}

/** Schalter im Profilmenü, nur für Admins sichtbar */
export function AdminSwitch({ className }: { className: string }) {
  const { canAdmin, isAdmin } = useMe()
  const change = useSwitch()
  if (!canAdmin) return null
  return (
    <button type="button" role="switch" aria-checked={isAdmin} onClick={change} className={className}>
      <LuShieldCheck className="size-5 shrink-0" aria-hidden /> <span className="flex-1">Admin-Modus</span>
      <span className={cx('flex h-7 w-12 shrink-0 items-center rounded-full p-1', isAdmin ? 'justify-end bg-leaf' : 'bg-ink-soft')} aria-hidden><span className="size-5 rounded-full bg-white" /></span>
    </button>
  )
}

/** Streifen unter der Kopfzeile, damit niemand vergisst, dass er gerade als Admin arbeitet */
export const AdminBar = () => (useAuth().adminMode ? <Bar /> : null)
function Bar() {
  const change = useSwitch()
  return (
    <div className="bg-honey-300 text-ink">
      <div className="mx-auto flex max-w-5xl items-center gap-2 px-4 md:px-8">
        <LuShieldCheck className="size-5 shrink-0" aria-hidden /> <span className="flex-1 font-bold">Admin-Modus ist an</span>
        <button type="button" onClick={change} className="-mr-2 min-h-11 rounded-xl px-2 font-bold underline underline-offset-4 hover:bg-honey-400">Ausschalten</button>
      </div>
    </div>
  )
}

/** Wer als Admin einem Link in die Verwaltung folgt, schaltet den Modus hier ein und bleibt auf der Seite */
export function AdminModeOff() {
  const change = useSwitch()
  return (
    <Page title="Verwaltung">
      <Empty title="Der Admin-Modus ist aus" text="Du nutzt die App gerade als normales Mitglied. Schalte den Admin-Modus ein, um hier weiterzumachen.">
        <Button onClick={change}><LuShieldCheck className="size-5" /> Admin-Modus einschalten</Button>
      </Empty>
    </Page>
  )
}
