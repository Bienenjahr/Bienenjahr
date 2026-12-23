import type { ReactNode } from 'react'
import { LuBellRing, LuCircleCheck, LuDatabaseBackup, LuHardDrive, LuTriangleAlert, LuUsers } from 'react-icons/lu'
import { q, useLoad } from '../lib/data'
import { fmtDateTime, fmtNum } from '../lib/format'
import { supabase } from '../lib/supabase'
import { Badge, Button, Card, cx, Loaded } from '../components/ui'

interface Run { at: string; ok: boolean; bytes?: number | null; note: string | null }
export interface SystemStateData {
  problems: string[]; db_bytes: number; db_limit: number; files_bytes: number; files_limit: number; files: number
  accounts: number; colonies: number; devices: number; backup: Run | null; backup_good: string | null; backups_30: number; reminders: Run | null
}
export const loadSystemState = () => q<SystemStateData>(supabase.rpc('system_state'))
const size = (bytes: number) => (bytes < 1024 * 1024 ? `${fmtNum(Math.ceil(bytes / 1024), 0)} KB` : `${fmtNum(bytes / 1024 / 1024, 0)} MB`)

/** Verwaltung, nur für Global Admins: Läuft alles, und gibt es eine frische Sicherung? */
export function SystemState() {
  const state = useLoad(loadSystemState, [])
  return (
    <Loaded state={state} text="Zustand wird geprüft …">
      {(s) => (
        <>
          <div className={cx('flex gap-3 rounded-2xl p-4', s.problems.length ? 'bg-alarm text-white' : 'bg-leaf-soft text-leaf')}>
            {s.problems.length ? <LuTriangleAlert className="mt-0.5 size-7 shrink-0" aria-hidden /> : <LuCircleCheck className="mt-0.5 size-7 shrink-0" aria-hidden />}
            <div>
              <h2 className="text-xl font-extrabold">{s.problems.length ? 'Bitte kümmere dich darum' : s.backup ? 'Alles in Ordnung' : 'Die App läuft'}</h2>
              {s.problems.length ? <ul>{s.problems.map((p) => <li key={p}>{p}</li>)}</ul> : !s.backup && <p>Die Datensicherung ist noch nicht eingerichtet.</p>}
            </div>
          </div>
          <Panel icon={<LuDatabaseBackup className="size-7" />} title="Datensicherung" badge={s.backup ? <Badge tone={s.backup.ok ? 'green' : 'red'}>{s.backup.ok ? 'Erfolgreich' : 'Fehlgeschlagen'}</Badge> : <Badge tone="grey">Noch keine</Badge>}>
            {s.backup ? (
              <>
                <p>Letzter Versuch: <b>{fmtDateTime(s.backup.at)}</b>{s.backup.ok && s.backup.bytes ? `, ${size(s.backup.bytes)}` : ''}</p>
                {!s.backup.ok && <p>Letzte gute Sicherung: <b>{s.backup_good ? fmtDateTime(s.backup_good) : 'keine'}</b></p>}
                <p className="text-ink-soft">{s.backups_30 === 1 ? 'Eine Sicherung' : `${s.backups_30} Sicherungen`} in den letzten 30 Tagen. Du findest sie bei GitHub.</p>
              </>
            ) : <p className="text-ink-soft">Nach der ersten Sicherung über GitHub steht hier, wann sie gelaufen ist.</p>}
          </Panel>
          <Panel icon={<LuBellRing className="size-7" />} title="Erinnerungen" badge={s.reminders ? <Badge tone={s.reminders.ok ? 'green' : 'red'}>{s.reminders.ok ? 'Läuft' : 'Fehler'}</Badge> : <Badge tone="grey">Noch kein Lauf</Badge>}>
            <p className="text-ink-soft">{s.reminders ? `Letzter Lauf: ${fmtDateTime(s.reminders.at)}. ` : ''}Die App verschickt sie jeden Morgen und prüft dabei auch die Datensicherung und den Speicherplatz.</p>
          </Panel>
          <Panel icon={<LuHardDrive className="size-7" />} title="Speicherplatz">
            <Meter label="Datenbank" used={s.db_bytes} limit={s.db_limit} />
            <Meter label={`Fotos (${s.files})`} used={s.files_bytes} limit={s.files_limit} />
          </Panel>
          <Panel icon={<LuUsers className="size-7" />} title="Nutzung">
            <p>{s.accounts} Konten, {s.colonies} aktive Völker, {s.devices === 1 ? 'ein Gerät' : `${s.devices} Geräte`} mit Mitteilungen</p>
          </Panel>
          <Button variant="soft" busy={state.loading} onClick={state.reload}>Neu prüfen</Button>
        </>
      )}
    </Loaded>
  )
}

const Panel = ({ icon, title, badge, children }: { icon: ReactNode; title: string; badge?: ReactNode; children: ReactNode }) => (
  <Card>
    <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1"><span className="text-honey-500" aria-hidden>{icon}</span><h2 className="min-w-max flex-1 text-xl font-extrabold">{title}</h2>{badge}</div>
    <div className="grid gap-1">{children}</div>
  </Card>
)

function Meter({ label, used, limit }: { label: string; used: number; limit: number }) {
  const share = Math.min(100, (used / limit) * 100)
  return (
    <div className="mb-2">
      <p className="flex justify-between gap-3"><span>{label}</span><b>{size(used)} von {size(limit)}</b></p>
      <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-honey-100" aria-hidden><div className={cx('h-full rounded-full', share > 80 ? 'bg-alarm' : 'bg-honey-400')} style={{ width: `${Math.max(1, share)}%` }} /></div>
    </div>
  )
}
