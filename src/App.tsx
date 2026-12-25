import { useEffect } from 'react'
import type { ReactNode } from 'react'
import { AuthProvider, isAdminRole, useAuth } from './lib/auth'
import { cameFromPasswordLink, isConfigured } from './lib/supabase'
import { navigate, usePath } from './lib/router'
import { Button, Empty, ErrorBox, Loading, Overlays } from './components/ui'
import { AdminModeOff } from './components/AdminMode'
import { Layout, Page } from './components/Layout'
import { AuthPage, NewPassword } from './pages/Auth'
import { Home } from './pages/Home'
import { HoneyStore } from './pages/HoneyStore'
import { Honey } from './pages/Honey'
import { ProfilePage } from './pages/Profile'
import { Colonies } from './pages/Colonies'
import { ColonyDetail } from './pages/ColonyDetail'
import { Club } from './pages/Club'
import { OrderDetail } from './pages/OrderDetail'
import { Admin, MemberDetail } from './pages/Admin'
import { NewsDetail } from './pages/NewsDetail'
import { Notifications } from './pages/Notifications'
import { signOut } from './lib/push'
import { RecordBook } from './pages/RecordBook'
import { Settings } from './pages/Settings'
import { LegalView } from './pages/Legal'
import type { LegalKey } from './lib/legal'
import { QuickEntry } from './pages/QuickEntry'
import { Reminders } from './pages/Reminders'
import { AdDetail } from './pages/Ads'
import { Pay } from './pages/Pay'
import { Statistics } from './pages/Statistics'
import { GlossaryDraft, GlossaryEntry } from './pages/Glossary'
import { Info, QuestionDetail } from './pages/Help'

export function App() {
  if (!isConfigured) {
    return (
      <div className="mx-auto max-w-lg p-6">
        <ErrorBox text="Die Verbindung zu Supabase fehlt. Trage VITE_SUPABASE_URL und VITE_SUPABASE_ANON_KEY in die Datei .env ein (siehe README)." />
      </div>
    )
  }
  return <AuthProvider><Routes /><Overlays /></AuthProvider>
}

const Centered = ({ children }: { children: ReactNode }) => <div className="mx-auto grid min-h-dvh max-w-lg content-center gap-4 p-6">{children}</div>

function Routes() {
  const { userId, profile, role, club, adminMode, loading, error, refresh } = useAuth()
  const path = usePath()
  useEffect(() => { if (cameFromPasswordLink) navigate('/passwort-neu', true) }, [])

  // Impressum und Datenschutz müssen immer erreichbar sein, auch ohne Konto oder bei gesperrtem Konto.
  const legal = path === '/impressum' || path === '/datenschutz' ? (path.slice(1) as LegalKey) : null
  if (legal && !(profile?.status === 'active')) return <LegalView page={legal} signedIn={false} />
  if (loading) return <Centered><Loading /></Centered>
  if (!userId) return <AuthPage path={path} />
  if (error || !profile) {
    return (
      <Centered>
        <ErrorBox text={error ?? 'Dein Profil konnte nicht geladen werden.'} retry={refresh} />
        <Button variant="ghost" onClick={() => signOut()}>Abmelden</Button>
      </Centered>
    )
  }
  if (profile.status === 'blocked') {
    return (
      <Centered>
        <Empty title="Dein Konto ist gesperrt" text="Bitte wende dich an die Verwaltung, um es wieder freischalten zu lassen.">
          <Button onClick={() => signOut()}>Abmelden</Button>
        </Empty>
      </Centered>
    )
  }
  if (path === '/passwort-neu') return <NewPassword />

  const [, section, id, sub] = path.split('/')
  const page = () => {
    if (legal) return <LegalView page={legal} signedIn />
    if (section === '' || ['anmelden', 'registrieren', 'passwort-vergessen'].includes(section)) return <Home />
    if (section === 'profil') return id === 'einstellungen' ? <Settings /> : <ProfilePage tab={id === 'bestand' || id === 'einkauf' ? id : 'profil'} />
    if (section === 'test' && role !== 'global_admin') return <Pay />
    if (section === 'mitteilungen') return <Notifications />
    if (section === 'honiglager') return <HoneyStore />
    if (section === 'statistik') return <Statistics />
    if (section === 'erinnerungen') return <Reminders />
    if (section === 'voelker' && id === 'schnelleingabe') return <QuickEntry />
    if (section === 'voelker' && id === 'bestandsbuch') return <RecordBook />
    if (section === 'voelker' && id === 'honig') return <Honey />
    if (section === 'voelker') return id ? <ColonyDetail key={id} id={id} /> : <Colonies />
    if (section === 'hilfe' && id === 'glossar') return sub ? <GlossaryEntry key={sub} id={sub} /> : <Info key="glossar" start="glossar" />
    if (section === 'hilfe' && (id === 'anzeigen' || id === 'empfehlen')) return <Info key={id} start={id} />
    if (section === 'hilfe' && id === 'anzeige' && sub) return <AdDetail key={sub} id={sub} />
    if (section === 'hilfe' && id === 'entwurf' && sub) return <GlossaryDraft key={sub} id={sub} />
    if (section === 'hilfe') return id === 'frage' && sub ? <QuestionDetail key={sub} id={sub} /> : <Info />
    if (section === 'verein' && club) return id === 'bestellung' && sub ? <OrderDetail key={sub} id={sub} /> : <Club key={`${club.id}/${id}`} start={id === 'links' || id === 'schwarm' || id === 'nachrichten' ? id : undefined} />
    if (section === 'nachricht' && id) return <NewsDetail key={id} id={id} />
    if (section === 'verwaltung' && isAdminRole(role) && !adminMode) return <AdminModeOff />
    if (section === 'verwaltung' && adminMode) return id === 'nachrichten' || ((id === 'rechtliches' || id === 'vereine' || id === 'zustand') && role === 'global_admin') ? <Admin tab={id} /> : id ? <MemberDetail key={id} id={id} /> : <Admin tab="mitglieder" />
    return (
      <Page title="Seite nicht gefunden">
        <Empty title="Hier ist nichts" text="Die Seite gibt es nicht, oder du hast keinen Zugriff darauf.">
          <Button onClick={() => navigate('/')}>Zur Startseite</Button>
        </Empty>
      </Page>
    )
  }
  return <Layout>{page()}</Layout>
}
