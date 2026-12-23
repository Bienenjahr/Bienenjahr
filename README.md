# Imkerverein Haiger und Umgebung

Web-App für Imkervereine: Völker und Stockkarte, Bestand, Neuigkeiten, Termine, Sammelbestellungen, Mitgliederverwaltung und Hilfebereich.
React, TypeScript, Tailwind CSS 4 und Supabase.

## Einrichten

**Ohne Kommandozeile:** `einrichtung/ANLEITUNG.html` im Browser öffnen und Schritt für Schritt folgen. Die Dateien dort entstehen mit
`node scripts/einrichtung.mjs` aus `supabase/`. Mit Kommandozeile geht es so:

Du brauchst Node.js ab Version 20 und ein Supabase-Projekt.

1. **Abhängigkeiten installieren**

   ```bash
   npm install
   cp .env.example .env
   ```

   Trage in `.env` die Projekt-URL und den öffentlichen Schlüssel ein (Supabase-Dashboard, API-Einstellungen).

2. **Datenbank anlegen**

   ```bash
   npx supabase login
   npx supabase link --project-ref DEINE-PROJEKT-REF
   npx supabase db push
   ```

   Ohne Kommandozeile: Führe alle Dateien aus `supabase/migrations` nacheinander im SQL-Editor aus.

3. **Adressen freigeben**: Trage unter Authentication, URL Configuration die Adresse deiner App als *Site URL* ein und erlaube als *Redirect URLs*
   `https://deine-adresse.de/**` und für die Entwicklung `http://localhost:5173/**`.

4. **App starten**: `npm run dev`

## Ersten Global Admin anlegen

Es gibt absichtlich kein vorbereitetes Admin-Konto mit Standardpasswort.

1. Registriere dich in der App ganz normal und bestätige deine E-Mail-Adresse.
2. Führe im SQL-Editor von Supabase aus:

   ```sql
   update public.user_roles set role = 'global_admin'
   where user_id = (select id from auth.users where email = 'deine@adresse.de');
   ```

3. Lade die App neu. Weitere Rollen vergibst du danach unter Verwaltung.

## Mitteilungen und Mitgliederverwaltung

Mitteilungen erscheinen unter der Glocke in der App und als Push auf dem Handy. Sie laufen direkt über die Push-Dienste von Google, Apple und Mozilla;
ein eigener Anbieter ist nicht nötig, und der Inhalt ist bis zum Gerät verschlüsselt.

1. Schlüssel einmalig erzeugen und wie angezeigt eintragen. Später nicht mehr ändern, sonst müssen alle Mitglieder Mitteilungen neu einschalten.

   ```bash
   npm run push-keys
   ```

2. Secrets setzen und die beiden Edge Functions veröffentlichen:

   ```bash
   npx supabase secrets set APP_URL=https://deine-adresse.de VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:verein@deine-adresse.de
   npx supabase functions deploy notify
   npx supabase functions deploy admin-members
   ```

3. Täglichen Zeitplan für Erinnerungen einrichten. Denke dir dafür ein langes, zufälliges Geheimnis aus:

   ```bash
   npx supabase secrets set CRON_SECRET=...
   npx supabase functions deploy reminders
   ```

   Aktiviere im Dashboard unter Integrations *Cron* sowie die Erweiterung `pg_net` und führe im SQL-Editor aus:

   ```sql
   select vault.create_secret('DEIN-GEHEIMNIS', 'cron_secret');
   select cron.schedule('erinnerungen', '0 5 * * *', $$
     select net.http_post(
       url := 'https://DEINE-PROJEKT-REF.supabase.co/functions/v1/reminders',
       headers := jsonb_build_object('x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')))
   $$);
   ```

   Die Uhrzeit gilt in UTC, 5 Uhr entspricht in Deutschland 6 Uhr im Winter und 7 Uhr im Sommer.

`APP_URL` muss genau der Adresse im Browser entsprechen, sonst blockiert der Browser die Aufrufe.

Benachrichtigungen aus dem Verein bekommt nur, wer zugestimmt hat. Mitglieder schalten sie im Profil unter Einstellungen ein.
Nachrichten schreibst du unter Verwaltung, Nachrichten.

**Auf dem Handy:** Push braucht eine Adresse mit https.
Android: App in Chrome öffnen, „App installieren“ wählen, im Profil unter Einstellungen Mitteilungen einschalten.
iPhone (ab iOS 16.4): in Safari „Teilen“, „Zum Home-Bildschirm“, die App von dort öffnen und im Profil unter Einstellungen Mitteilungen einschalten.

**E-Mails** verschickt die App nur für Registrierung, Einladung und vergessenes Passwort. Supabase liefert sie ohne eigenen Mailzugang nur an
Adressen aus deinem Supabase-Team und höchstens 2 pro Stunde. Für echte Mitglieder musst du daher unter Authentication einen SMTP-Zugang hinterlegen,
zum Beispiel das Postfach des Vereins. Übersetze dort auch die Vorlagen ins Deutsche.

## Veröffentlichen

`npm run build` erzeugt den Ordner `dist`. Weiterleitungen für Vercel und Netlify liegen bei. Trage dort dieselben Variablen wie in `.env` ein.

## Sicherheit vor dem Start

Diese Einstellungen liegen in Supabase und nicht im Code. Prüfe sie, bevor die ersten Mitglieder sich anmelden:

- [ ] Authentication: Bestätigung der E-Mail-Adresse eingeschaltet
- [ ] Authentication: Passwörter mindestens 8 Zeichen, geleakte Passwörter ablehnen (falls dein Tarif das anbietet)
- [ ] Authentication: beim Ändern des Passworts das bisherige oder eine erneute Anmeldung verlangen
- [ ] Authentication, URL Configuration: nur deine eigene Adresse als Redirect URL, `localhost` nach der Entwicklung entfernen
- [ ] Zwei-Faktor-Anmeldung für alle, die Zugang zu Supabase, zum Hosting oder zum Mail-Postfach haben
- [ ] Den `service_role`-Schlüssel, `VAPID_PRIVATE_KEY` und `CRON_SECRET` nirgends weitergeben und nie in `.env` der App eintragen
- [ ] Im Dashboard den *Security Advisor* öffnen und Meldungen prüfen
- [ ] `npm audit` ausführen und die erzeugte `package-lock.json` mit aufbewahren
- [ ] Regelmäßige Datensicherung einrichten
- [ ] `supabase/tests/rls_test.sql` in einem Testprojekt ausführen

`vercel.json` und `public/_headers` setzen Schutz-Header (unter anderem gegen eingeschleuste Skripte und Einbettung in fremde Seiten). Nutzt du für Supabase eine
eigene Domain, ergänze sie dort bei `img-src` und `connect-src`.

## Rollen

|  | Standard | Imker | Imker Plus | Unlimited | Verein | Vereins-Admin | Global Admin |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Start, Profil, Hilfe, Statistik (anonym) | ja | ja | ja | ja | ja | ja | ja |
| Aktive Völker | 5 | 30 | 65 | unbegrenzt | 60 | 60 | unbegrenzt |
| Preis pro Monat (nur Anzeige) | kostenlos | 2 € | 4 € | 20 € | | | |
| Personen, die die eigenen Stockkarten mit ausfüllen | 1 | 1 | 2 | 5 | 1 | 1 | 5 |
| Vereinsbereich | nein | nein | nein | nein | eigener Verein | eigener Verein | alle Vereine |
| Inhalte und Mitglieder verwalten | nein | nein | nein | nein | nein | eigener Verein | alle |
| Völker anderer Mitglieder | nein | nein | nein | nein | nein | eigener Verein, nur ansehen | bearbeiten |
| Vereine anlegen, Stufen vergeben, Hilfe moderieren, Impressum und Datenschutz | nein | nein | nein | nein | nein | nein | ja |
| Bestand, Einkaufsliste, Honiglager und Einnahmen, Erinnerungen anderer; Standorte nur, wenn eigens freigegeben | nein | nein | nein | nein | nein | nein | nein |

**Admin-Modus:** Admins und Global Admins nutzen die App zunächst wie normale Mitglieder. Im Profilmenü schalten sie den Admin-Modus ein, erst dann erscheinen
Verwaltung und Bearbeiten-Knöpfe. Nach dem Schließen der App ist er wieder aus. Er ist eine Hilfe in der Bedienung, kein Zugriffsschutz: Die Rechte hängen in der
Datenbank weiterhin an der Rolle. Das Schildchen „Admin“ (Funktion `admin_tags`) sehen nur Mitglieder desselben Vereins, das der Global Admins alle.

**Vereine** legt ein Global Admin unter Verwaltung → Vereine an. Aus dem Kürzel entstehen die beiden Rollen des Vereins, zum Beispiel `IHU` und
`Admin IHU`. In der Datenbank sind das `club` oder `admin` zusammen mit `user_roles.club_id`. Vereinsbereiche sind vollständig getrennt, die Hilfe nutzen
alle gemeinsam. Ein Konto gehört zu höchstens einem Verein.

Die Stufen Imker, Imker Plus und Unlimited sind zurzeit ausgeblendet. Zum Einschalten in `src/lib/types.ts` `TIERS` auf `true` setzen.

Wer sich registriert, startet mit Standard. Imker, Imker Plus und Unlimited fragt man beim Global Admin an, den Vereinszugang beim Admin des Vereins. Imker und Imker Plus heißen in der
Datenbank `pay` und `pay2`. Eine Zahlungsabwicklung ist nicht eingebaut. Archivierte Völker zählen nicht zum Limit. Wer auf eine kleinere Stufe wechselt, behält alle
Völker, kann aber erst unterhalb der Grenze neue anlegen. Die Grenzen stehen in `private.colony_limit` und `colonyLimit` in `src/lib/types.ts`.

Die Rechte stehen in den Migrationen als RLS-Regeln; die Oberfläche blendet nur aus. Test (nur in einem Testprojekt, alles wird zurückgerollt):

```bash
psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_test.sql
```

## Gut zu wissen

- **Ohne Empfang** starten App, Völker, Stockkarten und Erinnerungen vom Gerät. Neue Durchsichten, Ernten, Honigverkäufe, Erinnerungen und Fotos warten dort und werden
  später übertragen. Bearbeiten und Löschen brauchen Empfang. Voraussetzung: Die App war auf dem Gerät schon einmal mit Empfang geöffnet. In `npm run dev` greift der Start ohne Empfang nicht.
- Vereinsnamen und Kürzel ändert der Global Admin in der App. Der Name der App selbst steht in `src/lib/brand.ts`, `index.html`, `public/manifest.webmanifest` und `public/sw.js`.
- Stockkarten lassen sich einzeln oder gesammelt als PDF speichern. Das PDF entsteht auf dem Gerät und wird nirgends hochgeladen.
- Bestand, Einkaufsliste und Honiglager samt Einnahmen sieht in der App nur das Mitglied selbst, Standorte auch Mitarbeitende, denen es sie freigibt. Wer das Supabase-Projekt verwaltet, hat technisch immer Zugriff auf die Datenbank.
- **Glossar** (Hilfe): Alle Mitglieder schreiben und ergänzen Beiträge, sichtbar für alle Vereine. Jede Fassung liegt zuerst in `glossary_drafts`, frei gibt sie ein Admin aus dem Verein der schreibenden Person (ohne Verein oder als Vertretung ein Global Admin). Bilder liegen im Speicher `glossary` und sind erst nach der Freigabe für andere sichtbar.
- `feed_order_products` enthält die angebotenen Artikel mit Preis, `feed_order_items` die Mengen der Mitglieder.
- Datumsfelder zum Ausfüllen zeigt der Browser im Format der Geräteeinstellung. Überall sonst steht TT.MM.JJJJ.
- Impressum und Datenschutzerklärung füllst du unter Verwaltung, Rechtliches aus. Die Vorlagen sind keine Rechtsberatung. Lass beides vor dem Start prüfen
  und schließe Verträge zur Auftragsverarbeitung mit Supabase, dem Hosting- und dem Mail-Anbieter. Wähle für Supabase eine Region in der EU.
