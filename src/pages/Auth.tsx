import { useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { APP_NAME } from '../lib/brand'
import { useAuth } from '../lib/auth'
import { q, useLoad } from '../lib/data'
import { UserError } from '../lib/format'
import { Link, navigate } from '../lib/router'
import { cameFromPasswordLink, linkExpired, supabase } from '../lib/supabase'
import { Button, ErrorBox, TextField, toast, useAction, useForm } from '../components/ui'
import { LegalLinks, PrivacyConsent } from './Legal'
import { Logo } from '../components/Layout'

function Frame({ title, text, children }: { title: string; text?: string; children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-ink md:items-center md:justify-center md:p-8">
      <div className="flex flex-col items-center gap-1 p-5 text-center text-2xl font-black leading-tight text-honey-400"><Logo className="size-36" /> {APP_NAME}</div>
      <main className="w-full flex-1 rounded-t-3xl bg-honey-50 p-6 md:max-w-md md:flex-none md:rounded-3xl md:p-8">
        <h1 className="text-3xl font-black">{title}</h1>
        {text && <p className="mt-2 text-ink-soft">{text}</p>}
        <div className="mt-6 grid gap-4">{children}</div>
        <LegalLinks className="mt-6 border-t border-honey-200 pt-2 text-ink-soft" />
      </main>
    </div>
  )
}
const textLink = 'inline-flex min-h-12 items-center font-bold underline decoration-honey-500 decoration-2 underline-offset-4'

export function AuthPage({ path }: { path: string }) {
  if (path === '/registrieren') return <Register />
  if (path === '/passwort-vergessen') return <Forgot />
  return <Login />
}

function Login() {
  const { f, set } = useForm({ email: '', password: '' })
  const { busy, error, run } = useAction()
  const submit = (e: FormEvent) => {
    e.preventDefault()
    run(async () => { await q(supabase.auth.signInWithPassword({ email: f.email.trim(), password: f.password })) }, true)
  }
  return (
    <Frame title="Anmelden" text="Schön, dass du da bist. Melde dich an, um deine Völker zu sehen.">
      {linkExpired && <ErrorBox text="Dieser Link ist abgelaufen oder wurde schon benutzt. Fordere bitte einen neuen an." />}
      <form className="grid gap-4" onSubmit={submit}>
        <TextField label="E-Mail" type="email" autoComplete="email" required value={f.email} onChange={set('email')} />
        <TextField label="Passwort" type="password" autoComplete="current-password" required value={f.password} onChange={set('password')} />
        {error && <ErrorBox text={error} />}
        <Button type="submit" busy={busy} full>Anmelden</Button>
      </form>
      <div className="flex flex-wrap justify-between gap-x-6">
        <Link to="/registrieren" className={textLink}>Konto erstellen</Link>
        <Link to="/passwort-vergessen" className={textLink}>Passwort vergessen</Link>
      </div>
    </Frame>
  )
}

function Register() {
  const { f, set } = useForm({ name: '', email: '', password: '', agreed: false })
  const { busy, error, run } = useAction()
  const [sent, setSent] = useState(false)
  if (sent) {
    return (
      <Frame title="Fast geschafft" text={`Wir haben dir eine E-Mail an ${f.email} geschickt. Tippe auf den Link darin, um dein Konto zu bestätigen. Schau auch im Spam-Ordner nach.`}>
        <Link to="/anmelden" className={textLink}>Zur Anmeldung</Link>
      </Frame>
    )
  }
  return (
    <Frame title="Konto erstellen">
      <form className="grid gap-4" onSubmit={(e: FormEvent) => {
        e.preventDefault()
        run(async () => {
          const { session } = await q(supabase.auth.signUp({
            email: f.email.trim(), password: f.password,
            options: { data: { full_name: f.name.trim(), datenschutz_am: new Date().toISOString() }, emailRedirectTo: window.location.origin },
          }))
          if (!session) setSent(true)
        }, true)
      }}>
        <TextField label="Vor- und Nachname" autoComplete="name" required value={f.name} onChange={set('name')} maxLength={120} />
        <TextField label="E-Mail" type="email" autoComplete="email" required value={f.email} onChange={set('email')} />
        <TextField label="Passwort" type="password" autoComplete="new-password" minLength={8} required hint="Mindestens 8 Zeichen" value={f.password} onChange={set('password')} />
        {error && <ErrorBox text={error} />}
        <PrivacyConsent checked={f.agreed} onChange={set('agreed')} />
        <Button type="submit" busy={busy} full>Konto erstellen</Button>
      </form>
      <Link to="/anmelden" className={textLink}>Ich habe schon ein Konto</Link>
    </Frame>
  )
}

function Forgot() {
  const { f, set } = useForm({ email: '' })
  const { busy, error, run } = useAction()
  const [sent, setSent] = useState(false)
  return (
    <Frame title="Passwort zurücksetzen"
      text={sent ? 'Falls es ein Konto mit dieser Adresse gibt, ist jetzt eine E-Mail mit einem Link unterwegs.' : 'Wir schicken dir einen Link, mit dem du ein neues Passwort festlegst.'}>
      {!sent && (
        <form className="grid gap-4" onSubmit={(e: FormEvent) => {
          e.preventDefault()
          run(async () => {
            await q(supabase.auth.resetPasswordForEmail(f.email.trim(), { redirectTo: `${window.location.origin}/passwort-neu` }))
            setSent(true)
          }, true)
        }}>
          <TextField label="E-Mail" type="email" autoComplete="email" required value={f.email} onChange={set('email')} />
          {error && <ErrorBox text={error} />}
          <Button type="submit" busy={busy} full>Link anfordern</Button>
        </form>
      )}
      <Link to="/anmelden" className={textLink}>Zur Anmeldung</Link>
    </Frame>
  )
}

/** Für den Link aus der Passwort-Mail und aus der Einladung */
export function NewPassword() {
  const { profile, refresh } = useAuth()
  const { f, set } = useForm({ name: profile?.full_name ?? '', old: '', password: '', again: '', agreed: false })
  const { busy, error, run } = useAction()
  const needsName = !profile?.full_name
  // Wer eingeladen wurde, hat noch nicht zugestimmt. Der Zeitpunkt steht danach am Konto.
  const agreement = useLoad(async () => (await supabase.auth.getSession()).data.session?.user.user_metadata?.datenschutz_am ?? null, [])
  const asks = cameFromPasswordLink && !agreement.loading && !agreement.data
  return (
    <Frame title="Passwort festlegen" text="Wähle ein Passwort, mit dem du dich künftig anmeldest.">
      <form className="grid gap-4" onSubmit={async (e: FormEvent) => {
        e.preventDefault()
        const ok = await run(async () => {
          if (f.password !== f.again) throw new UserError('Die beiden Passwörter stimmen nicht überein.')
          // Am entsperrten Handy soll niemand einfach das Passwort ändern können
          if (!cameFromPasswordLink) {
            await q(supabase.auth.signInWithPassword({ email: profile!.email, password: f.old })).catch((err: { code?: string }) => {
              throw err?.code === 'invalid_credentials' ? new UserError('Das bisherige Passwort stimmt nicht.') : err
            })
          }
          await q(supabase.auth.updateUser({ password: f.password, ...(asks ? { data: { datenschutz_am: new Date().toISOString() } } : {}), ...(cameFromPasswordLink ? {} : { current_password: f.old }) }))
          await supabase.auth.signOut({ scope: 'others' }).catch(() => undefined) // andere Geräte abmelden
          if (needsName) await q(supabase.from('profiles').update({ full_name: f.name.trim() }).eq('id', profile!.id))
          await refresh()
        }, true)
        if (ok) { toast('Passwort gespeichert'); navigate('/', true) }
      }}>
        {needsName && <TextField label="Vor- und Nachname" autoComplete="name" required value={f.name} onChange={set('name')} maxLength={120} />}
        {!cameFromPasswordLink && <TextField label="Bisheriges Passwort" type="password" autoComplete="current-password" required value={f.old} onChange={set('old')} />}
        <TextField label="Neues Passwort" type="password" autoComplete="new-password" minLength={8} required hint="Mindestens 8 Zeichen" value={f.password} onChange={set('password')} />
        <TextField label="Passwort wiederholen" type="password" autoComplete="new-password" minLength={8} required value={f.again} onChange={set('again')} />
        {error && <ErrorBox text={error} />}
        {asks && <PrivacyConsent checked={f.agreed} onChange={set('agreed')} />}
        <Button type="submit" busy={busy} full>Passwort speichern</Button>
      </form>
      {!cameFromPasswordLink && <Link to="/profil/einstellungen" className={textLink}>Abbrechen</Link>}
    </Frame>
  )
}
