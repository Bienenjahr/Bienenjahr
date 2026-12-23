import type { ReactNode } from 'react'
import { LuBoxes, LuClipboardList, LuDroplets, LuShieldCheck } from 'react-icons/lu'
import { q, useLoad } from '../lib/data'
import { fmtDate, fmtNum } from '../lib/format'
import { supabase } from '../lib/supabase'
import { Page } from '../components/Layout'
import { Badge, Card, Loaded } from '../components/ui'

/** Fehlt ein Wert, tragen zu wenige Mitglieder dazu bei. Das entscheidet die Datenbank, genaue Zahlen kommen hier nie an. */
interface Stats { at: string | null; values: Record<string, number> }

const WORK: [string, string][] = [['durchsichten', 'Durchsichten'], ['zaehlungen', 'Varroa-Zählungen'], ['behandlungen', 'Varroa-Behandlungen'], ['koeniginnen', 'Neue Königinnen'], ['verluste', 'Verlorene Völker']]
const about = (n: number) => `rund ${fmtNum(n, 0)}`

/** Anonyme Zahlen aus der ganzen App, für alle Angemeldeten */
export function Statistics() {
  const state = useLoad(() => q<Stats>(supabase.rpc('app_stats')), [])
  return (
    <Page title="Statistik" action={<Badge tone="hive">Beta</Badge>}>
      <Loaded state={state} text="Statistik wird geladen …">
        {({ at, values }) => {
          const years = (names: string[]) => Object.keys(values).filter((k) => names.includes(k.replace(/_\d+$/, ''))).map((k) => Number(k.slice(-4)))
          const honey = [...new Set(years(['honig']))].sort()
          const most = Math.max(...honey.map((y) => values[`honig_${y}`]))
          const year = Math.max(...years(WORK.map(([k]) => k)))
          const { mitglieder = 0, vereine = 0, voelker, wirtschaft, ableger } = values
          return (
            <>
              <p className="text-ink-soft">Anonyme Zahlen aus der ganzen App, über alle Vereine hinweg.{at && ` Stand: ${fmtDate(at)}`}</p>
              <Card>
                <dl className="grid grid-cols-2 gap-4">
                  <Figure label={mitglieder === 1 ? 'Mitglied' : 'Mitglieder'} value={fmtNum(mitglieder, 0)} />
                  <Figure label={vereine === 1 ? 'Verein' : 'Vereine'} value={fmtNum(vereine, 0)} />
                </dl>
              </Card>
              <Panel icon={<LuBoxes className="size-7" />} title="Aktive Völker">
                {voelker === undefined ? <TooFew /> : (
                  <>
                    <p className="text-3xl font-black leading-tight">{about(voelker)}</p>
                    {wirtschaft !== undefined && ableger !== undefined ? (
                      <>
                        <div className="mt-2 flex h-4 gap-0.5 overflow-hidden rounded-full" aria-hidden>
                          <div className="bg-honey-400" style={{ width: `${(wirtschaft / voelker) * 100}%` }} /><div className="flex-1 bg-leaf" />
                        </div>
                        <ul className="mt-2 flex flex-wrap gap-x-6 gap-y-1">
                          <Key color="bg-honey-400" label="Wirtschaftsvölker" value={wirtschaft} /><Key color="bg-leaf" label="Ableger" value={ableger} />
                        </ul>
                      </>
                    ) : <p className="text-ink-soft">Für die Aufteilung in Wirtschaftsvölker und Ableger gibt es noch zu wenige Angaben.</p>}
                  </>
                )}
              </Panel>
              <Panel icon={<LuDroplets className="size-7" />} title="Geernteter Honig">
                {honey.length ? (
                  <ul className="grid gap-3">
                    {honey.map((y) => (
                      <li key={y}>
                        <p className="flex justify-between gap-3"><span>{y}</span><b>{about(values[`honig_${y}`])} kg</b></p>
                        <div className="mt-1 h-4 overflow-hidden rounded-full bg-honey-100" aria-hidden><div className="h-full rounded-full bg-honey-400" style={{ width: `${(values[`honig_${y}`] / most) * 100}%` }} /></div>
                      </li>
                    ))}
                  </ul>
                ) : <TooFew />}
              </Panel>
              <Panel icon={<LuClipboardList className="size-7" />} title={Number.isFinite(year) ? `Am Bienenstand ${year}` : 'Am Bienenstand'}>
                {Number.isFinite(year) ? (
                  <dl className="divide-y divide-honey-200">
                    {WORK.map(([key, label]) => {
                      const n = values[`${key}_${year}`]
                      return <div key={key} className="flex flex-wrap justify-between gap-x-3 py-2"><dt>{label}</dt>{n === undefined ? <dd className="text-ink-soft">zu wenige Angaben</dd> : <dd className="font-bold">{about(n)}</dd>}</div>
                    })}
                  </dl>
                ) : <TooFew />}
              </Panel>
              <Panel icon={<LuShieldCheck className="size-7" />} title="So bleibt es anonym">
                <ul className="grid list-disc gap-1 pl-5 text-ink-soft">
                  <li>Eine Zahl erscheint erst, wenn mindestens 5 Mitglieder dazu beitragen und keines davon mehr als die Hälfte ausmacht.</li>
                  <li>Völker und Einträge sind auf 5 gerundet, Honig auf 10 kg.</li>
                  <li>Neue Zahlen gibt es höchstens einmal in der Woche. Kommen nur einzelne Mitglieder dazu, bleibt der alte Wert stehen.</li>
                  <li>Namen, Standorte und einzelne Vereine kommen nicht vor.</li>
                </ul>
              </Panel>
              <p className="text-ink-soft">Diese Seite ist neu und wird noch erprobt.</p>
            </>
          )
        }}
      </Loaded>
    </Page>
  )
}

const Figure = ({ label, value }: { label: string; value: string }) => <div className="flex flex-col-reverse"><dt className="text-ink-soft">{label}</dt><dd className="text-3xl font-black leading-tight">{value}</dd></div>
const Key = ({ color, label, value }: { color: string; label: string; value: number }) => <li className="flex items-center gap-2"><span className={`size-3.5 rounded-full ${color}`} aria-hidden />{label}: <b>{about(value)}</b></li>
const TooFew = () => <p className="text-ink-soft">Noch zu wenige Angaben. Die Zahl erscheint, sobald genug Mitglieder dazu beitragen.</p>
const Panel = ({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) => (
  <Card>
    <div className="mb-2 flex items-center gap-3"><span className="text-honey-500" aria-hidden>{icon}</span><h2 className="text-xl font-extrabold">{title}</h2></div>
    {children}
  </Card>
)
