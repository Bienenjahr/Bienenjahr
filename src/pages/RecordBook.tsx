import { useState } from 'react'
import { LuDownload, LuShare2, LuTriangleAlert } from 'react-icons/lu'
import { useMe } from '../lib/auth'
import { loadApiaries, loadColonies } from '../lib/colonies'
import { useLoad } from '../lib/data'
import { fmtDate, fmtNum, isoDay } from '../lib/format'
import { useOnSynced } from '../lib/offline'
import { loadBook, placed, toBook } from '../lib/recordBook'
import type { BookRow } from '../lib/recordBook'
import { canShare, saveFile, shareFile } from '../lib/saveFile'
import { loadShares, shareName } from '../lib/shares'
import { Button, Card, Empty, Loaded, Select, useAction } from '../components/ui'
import { Page } from '../components/Layout'

/** Alle Varroabehandlungen der eigenen Völker auf einen Blick, als Nachweis fürs Veterinäramt */
export function RecordBook() {
  const { me } = useMe()
  const [year, setYear] = useState('')
  const [file, setFile] = useState<{ name: string; blob: Blob } | null>(null)
  const { busy, run } = useAction()
  const state = useLoad(async () => {
    const [colonies, apiaries, shares] = await Promise.all([loadColonies(me.id), loadApiaries(me.id), loadShares().catch(() => [])])
    return { rows: toBook(await loadBook(me.id, colonies.map((c) => c.id)), colonies), sites: new Map(apiaries.map((a) => [a.id, a.name])), shares }
  }, [me.id])
  useOnSynced(state.reload)
  const nameOf = (id: string | null) => (!id || id === me.id ? me.full_name || me.email : shareName(state.data?.shares.find((s) => s.user_id === id) ?? { name: null, email: 'Mitarbeit' }))
  const within = (r: BookRow) => !year || r.from.startsWith(year) || Boolean(r.to?.startsWith(year))
  const make = (rows: BookRow[], sites: Map<string, string>) => run(async () => {
    const { buildRecordPdf } = await import('../lib/recordPdf')
    const bytes = await buildRecordPdf({ rows, sites, keeper: me.full_name, vetNumber: me.vet_office_number, period: year || 'alle Einträge', nameOf })
    const made = { name: `Bestandsbuch_${year || isoDay().replaceAll('-', '_')}.pdf`, blob: new Blob([bytes as BlobPart], { type: 'application/pdf' }) }
    setFile(made)
    if (!canShare(made.name, made.blob)) await saveFile(made.name, made.blob)
  })
  return (
    <Page title="Bestandsbuch" back={{ to: '/voelker', label: 'Völker' }}>
      <p className="text-ink-soft">Alle Behandlungen deiner Völker, auch der archivierten. Gleiche Behandlungen am selben Tag stehen in einer Zeile. Hebe die Nachweise und Kaufbelege mindestens 5 Jahre auf.</p>
      <Loaded state={state} text="Bestandsbuch wird geladen …">
        {({ rows, sites }) => {
          if (!rows.length) return <Empty title="Noch keine Behandlung" text="Trag Ameisen- oder Oxalsäure in der Stockkarte unter Varroa oder in der Schnelleingabe ein. Dann steht sie auch hier." />
          const years = [...new Set(rows.flatMap((r) => [r.from.slice(0, 4), r.to?.slice(0, 4) ?? r.from.slice(0, 4)]))].sort().reverse()
          const list = rows.filter(within)
          const gaps = list.filter((r) => r.missing.length).length
          return (
            <>
              <div className="grid items-end gap-3 sm:grid-cols-2">
                <Select label="Jahr" options={Object.fromEntries(years.map((y) => [` ${y}`, y]))} empty="Alle Jahre" value={year && ` ${year}`} onChange={(v) => { setYear(v.trim()); setFile(null) }} />
                <Button full busy={busy} onClick={() => make(list, sites)}><LuDownload className="size-5" /> Als PDF</Button>
              </div>
              {file && canShare(file.name, file.blob) && (
                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => run(() => shareFile(file.name, file.blob))}><LuShare2 className="size-5" /> PDF teilen</Button>
                  <Button variant="soft" onClick={() => run(async () => saveFile(file.name, file.blob))}><LuDownload className="size-5" /> PDF speichern</Button>
                </div>
              )}
              {gaps > 0 && <p className="flex gap-2 rounded-xl bg-honey-100 p-3 font-bold"><LuTriangleAlert className="mt-0.5 size-5 shrink-0" aria-hidden /> {gaps === 1 ? 'Bei einem Eintrag fehlen' : `Bei ${gaps} Einträgen fehlen`} Angaben. Du ergänzt sie in der Stockkarte unter Varroa.</p>}
              <Card className="py-1!">
                <ul>
                  {list.map((r) => (
                    <li key={r.key} className="border-b border-honey-200 py-3 [overflow-wrap:anywhere] last:border-0">
                      <p className="font-extrabold">{fmtDate(r.from)}{r.to && r.to !== r.from && ` bis ${fmtDate(r.to)}`}, {r.product}</p>
                      <p>{[r.amount !== null && `${fmtNum(r.amount, 2)} ${r.unit} je Volk`, r.method, r.waiting !== null && `Wartezeit ${r.waiting} Tage`, r.batch && `Charge ${r.batch}`, r.supplier].filter(Boolean).join(', ')}</p>
                      <p className="text-ink-soft">{r.colonies.length === 1 ? 'Ein Volk' : `${r.colonies.length} Völker`}: {placed(r.colonies, sites)}</p>
                      <p className="text-sm text-ink-soft">{[`Behandelt von ${nameOf(r.by)}`, r.note].filter(Boolean).join('. ')}</p>
                      {r.missing.length > 0 && <p className="text-sm font-bold text-alarm">Fehlt: {r.missing.join(', ')}</p>}
                    </li>
                  ))}
                </ul>
              </Card>
            </>
          )
        }}
      </Loaded>
    </Page>
  )
}
