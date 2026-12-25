import { OPERATOR } from './brand'
import { q } from './data'
import { supabase } from './supabase'

export type LegalKey = 'impressum' | 'datenschutz'
export interface LegalPage { key: LegalKey; body: string; updated_at: string }
export const LEGAL: Record<LegalKey, string> = { impressum: 'Impressum', datenschutz: 'Datenschutzerklärung' }

export const loadLegal = (key: LegalKey) => q<LegalPage>(supabase.from('legal_pages').select('*').eq('key', key).single())
/** Platzhalter in eckigen Klammern sind noch auszufüllen */
export const openBlanks = (body: string) => body.match(/\[[^\]\n]+\]/g) ?? []

/** Vorlagen zum Ausfüllen. Sie ersetzen keine rechtliche Prüfung. Zeilen mit "# " werden Überschriften. */
export const TEMPLATES: Record<LegalKey, string> = {
  impressum: `# Angaben gemäß § 5 DDG
${OPERATOR} [Rechtsform, z. B. e. V.]
[Straße und Hausnummer]
[Postleitzahl und Ort]

# Vertreten durch
[Vor- und Nachname, Funktion, z. B. 1. Vorsitz]

# Kontakt
Telefon: [Telefonnummer]
E-Mail: [E-Mail-Adresse]

# Vereinsregister
Registergericht: [Amtsgericht]
Registernummer: [VR-Nummer]

# Verantwortlich für den Inhalt
[Vor- und Nachname, Anschrift]
`,
  datenschutz: `# Verantwortlich
${OPERATOR}, [Anschrift]
E-Mail: [E-Mail-Adresse]

# Welche Daten wir verarbeiten
Konto: Name, E-Mail-Adresse und Passwort. Das Passwort wird nur verschlüsselt gespeichert.
Freiwillige Angaben: Profilbild, Bundesland, Mitgliedsnummer und Veterinäramt-Nummer.
Imkerei: Standorte, Völker, Stockkarten, Erinnerungen, Ernten, Fotos, Bestand, Einkaufsliste sowie Honiglager mit Verkäufen und Einnahmen.
Verein: Zu- und Absagen zu Terminen, Mengen in Sammelbestellungen, vorgeschlagene Links und Schwarmmeldungen mit Ort, Ansprechperson und Telefonnummer.
Hilfebereich: Fragen, Antworten und Vorschläge.
Technik: Beim Aufruf der App fallen Verbindungsdaten wie die IP-Adresse an.

# Wofür und auf welcher Grundlage
Wir brauchen diese Daten, um dir die App und die Angebote des Vereins bereitzustellen (Art. 6 Abs. 1 Buchst. b DSGVO). Benachrichtigungen bekommst du nur, wenn du sie einschaltest (Art. 6 Abs. 1 Buchst. a DSGVO). Du kannst sie jederzeit in den Einstellungen abschalten. [Grundlagen rechtlich prüfen]

# Wer deine Daten sieht
Standorte, Bestand, Einkaufsliste und Honiglager siehst in der App nur du. Völker und Stockkarten können neben dir nur die Global Admins ansehen, aber nicht ändern. Die Admins deines Vereins sehen nur, wie viele Völker und Ableger du hast.
Name, Kontaktdaten, Zusagen und Bestellmengen sehen die Admins deines Vereins.
Verbindest du dein Konto mit einer anderen Person, kann sie deine Völker sehen und die Stockkarten mit ausfüllen, bis einer von euch die Verbindung beendet. Deine Standorte sieht sie nur, wenn du das eigens freigibst. Sie sieht dabei deinen Namen und deine E-Mail-Adresse.
Schwarmmeldungen samt Ansprechperson und Telefonnummer sehen alle Mitglieder deines Vereins.
Fragen, Antworten und Vorschläge sehen alle angemeldeten Personen, auch aus anderen Vereinen, zusammen mit deinem Namen.

# Dienstleister
Datenbank, Anmeldung und Dateispeicher: Supabase, Serverstandort [Region des Projekts]
Bereitstellung der App: [Hosting-Anbieter]
Versand von E-Mails zu deinem Konto: [Mail-Anbieter]
Mitteilungen auf dein Gerät laufen über den Push-Dienst deines Browsers, zum Beispiel von Google, Apple oder Mozilla. Der Inhalt ist dabei verschlüsselt.
[Übermittlung in Länder außerhalb der EU prüfen und beschreiben]

# Speicherung auf deinem Gerät
Die App speichert deine Anmeldung im Browser, damit du angemeldet bleibst. Damit sie auch ohne Empfang funktioniert, liegen dort außerdem Kopien deiner Völker, Stockkarten und Erinnerungen sowie Vereinstermine. Beim Abmelden werden diese Kopien gelöscht. Es gibt keine Werbung und keine Auswertung deines Verhaltens.

# Wie lange wir Daten speichern
Wir speichern deine Daten, solange dein Konto besteht. Wird es gelöscht, löschen wir auch Profil, Völker, Stockkarten, Bestand und Fotos. Deine Beiträge im Hilfebereich bleiben ohne deinen Namen stehen. [Aufbewahrungsfristen und Datensicherungen ergänzen]

# Deine Rechte
Du hast das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung der Verarbeitung, Datenübertragbarkeit und Widerspruch. Eine Einwilligung kannst du jederzeit für die Zukunft widerrufen. Schreib dazu an [E-Mail-Adresse].
Du kannst dich auch bei einer Datenschutz-Aufsichtsbehörde beschweren: [zuständige Behörde des Bundeslandes]
`,
}
