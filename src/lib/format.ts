const pad = (n: number) => String(n).padStart(2, '0')

/** Heutiges Datum in Ortszeit als JJJJ-MM-TT */
export function isoDay(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
/** TT.MM.JJJJ, für reine Datumswerte und Zeitstempel */
export function fmtDate(value: string | null | undefined) {
  if (!value) return '–'
  const day = value.length === 10 ? value : isoDay(new Date(value))
  const [y, m, d] = day.split('-')
  return `${d}.${m}.${y}`
}
export function fmtDateTime(value: string) {
  const d = new Date(value)
  return `${fmtDate(value)}, ${pad(d.getHours())}:${pad(d.getMinutes())} Uhr`
}
/** „heute“, „gestern“, „vor 12 Tagen“; was länger her ist, mit Datum */
export function ago(iso: string) {
  const days = Math.round((Date.parse(isoDay()) - Date.parse(iso)) / 864e5)
  return days <= 0 ? 'heute' : days === 1 ? 'gestern' : days < 100 ? `vor ${days} Tagen` : `am ${fmtDate(iso)}`
}
/** Zeitstempel für <input type="datetime-local"> */
export function toLocalInput(value: string) {
  const d = new Date(value)
  return `${isoDay(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
export const fmtNum = (n: number, digits = 2) => new Intl.NumberFormat('de-DE', { maximumFractionDigits: digits }).format(n)
export const fmtKg = (n: number) => `${fmtNum(n)} kg`
export const fmtEuro = (n: number) => new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(n)

/** Liest "12,5", "12.5" und "1.250,5". Leer ergibt null, Unlesbares löst eine verständliche Meldung aus. */
export function parseNum(text: string, label: string, { min = 0, max = 99999, int = false } = {}): number | null {
  let t = text.trim().replace(/\s/g, '')
  if (!t) return null
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.')
  const n = Number(t)
  if (!Number.isFinite(n) || (int && !Number.isInteger(n))) throw new UserError(`${label}: Bitte eine ${int ? 'ganze ' : ''}Zahl eingeben.`)
  if (n < min || n > max) throw new UserError(`${label}: Der Wert muss zwischen ${fmtNum(min)} und ${fmtNum(max)} liegen.`)
  return n
}
export function requireNum(text: string, label: string, opts?: { min?: number; max?: number; int?: boolean }) {
  const n = parseNum(text, label, opts)
  if (n === null) throw new UserError(`${label}: Bitte ausfüllen.`)
  return n
}
export const numText = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n).replace('.', ','))
export const orNull = (s: string) => s.trim() || null

/** Fehler, dessen Text direkt angezeigt werden darf */
export class UserError extends Error {}

const MESSAGES: Record<string, string> = {
  LOGIN_AGAIN: 'Bitte gib dein Passwort noch einmal ein.',
  AD_CLUB: 'Du bist in keinem Verein. Wähle „Alle in der App“.',
  POLL_LOCKED: 'Es wurde schon abgestimmt. Du kannst nur noch das Enddatum ändern.',
  POLL_CLOSED: 'Diese Abstimmung ist beendet.',
  POLL_CHOICE: 'Bitte prüfe deine Auswahl.',
  invalid_credentials: 'E-Mail oder Passwort stimmt nicht.',
  email_not_confirmed: 'Bitte bestätige zuerst deine E-Mail-Adresse. Den Link findest du in deinem Postfach.',
  user_already_exists: 'Für diese E-Mail-Adresse gibt es schon ein Konto. Melde dich an oder setze dein Passwort zurück.',
  email_exists: 'Für diese E-Mail-Adresse gibt es schon ein Konto.',
  weak_password: 'Das Passwort ist zu schwach. Nimm mindestens 8 Zeichen, am besten gemischt.',
  email_address_not_authorized: 'An diese Adresse können noch keine E-Mails verschickt werden. Der Mailversand ist noch nicht eingerichtet.',
  same_password: 'Das neue Passwort muss sich vom alten unterscheiden.',
  user_banned: 'Dein Konto ist gesperrt. Bitte wende dich an die Verwaltung.',
  over_email_send_rate_limit: 'Es wurden gerade zu viele E-Mails verschickt. Versuche es in einigen Minuten erneut.',
  over_request_rate_limit: 'Zu viele Versuche. Bitte warte einen Moment.',
  email_address_invalid: 'Diese E-Mail-Adresse ist ungültig.',
  signup_disabled: 'Die Registrierung ist geschlossen. Bitte lass dich einladen.',
  LAST_ADMIN: 'Das geht nicht: Du bist der letzte Admin. Mach zuerst jemand anderen zum Admin.',
  CLUB_REQUIRED: 'Bitte wähle für diese Rolle einen Verein aus.',
  COLONY_LIMIT: 'Für dieses Konto sind keine weiteren aktiven Völker möglich. Archiviere ein Volk, um Platz zu schaffen.',
  LAST_GLOBAL_ADMIN: 'Das geht nicht: Es muss mindestens ein aktiver Global Admin übrig bleiben.',
  GLOBAL_ONLY: 'Das kann nur ein Global Admin.',
  EMAIL_INVALID: 'Diese E-Mail-Adresse ist ungültig.',
  SHARE_SELF: 'Das ist deine eigene Adresse. Gib die Adresse der anderen Person ein.',
  SHARE_EXISTS: 'Diese Person hast du schon eingeladen.',
  SHARE_LIMIT: 'Mehr Personen sind mit deiner Rolle nicht möglich.',
  UNLIMITED_NO_CLUB: 'Mit Unlimited ist kein Vereinszugang möglich.',
  HONEY_KG: 'So viel Honig ist in den gewählten Gebinden nicht. Prüfe Anzahl und Glasgröße.',
  HONEY_STOCK: 'So viele Gläser sind nicht mehr im Lager. Prüfe die Anzahl.',
  HONEY_USED: 'Das geht nicht mehr: Von dieser Abfüllung ist schon etwas ausgebucht oder weiterverarbeitet.',
  GLOSSARY_CHANGED: 'Der Beitrag wurde inzwischen geändert oder schon bearbeitet. Lade die Seite neu und sieh ihn dir noch einmal an.',
  RATE_LIMIT: 'Das waren gerade sehr viele Einträge. Bitte warte eine Weile und versuche es dann erneut.',
  reauthentication_needed: 'Bitte melde dich zur Sicherheit ab und neu an, dann kannst du das Passwort ändern.',
  SELF: 'Das eigene Konto kannst du hier nicht sperren oder löschen.',
  '42501': 'Dafür fehlt dir die Berechtigung, oder die Frist ist abgelaufen.',
  '23505': 'Diesen Eintrag gibt es schon.',
  '23503': 'Ein verknüpfter Eintrag existiert nicht mehr. Lade die Seite neu.',
  '23514': 'Eine Angabe ist ungültig. Bitte prüfe deine Eingaben.',
  '22003': 'Eine Zahl ist zu groß. Bitte prüfe deine Eingaben.',
  PGRST116: 'Der Eintrag wurde nicht gefunden oder du darfst ihn nicht ändern.',
}

export function errorText(e: unknown): string {
  if (e instanceof UserError) return e.message
  const err = (e ?? {}) as { code?: string; message?: string; name?: string }
  if (err.message && MESSAGES[err.message]) return MESSAGES[err.message]
  if (err.code && MESSAGES[err.code]) return MESSAGES[err.code]
  if (/dynamically imported|importing a module/i.test(err.message ?? '') && navigator.onLine) return 'Es gibt eine neue Version der App. Schließe die App und öffne sie neu.'
  if (/fetch|network|load failed/i.test(`${err.message} ${err.name}`)) return 'Keine Verbindung. Prüfe dein Internet und versuche es erneut.'
  return 'Das hat nicht geklappt. Bitte versuche es noch einmal.'
}
