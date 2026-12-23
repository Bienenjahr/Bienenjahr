import { useState } from 'react'
import { LuDownload, LuFileText, LuShare2 } from 'react-icons/lu'
import { useMe } from '../lib/auth'
import { LOGO_URL } from '../lib/brand'
import { loadApiaries } from '../lib/colonies'
import { q, useLoad } from '../lib/data'
import { isoDay, UserError } from '../lib/format'
import { canShare, saveFile, shareFile } from '../lib/saveFile'
import { supabase } from '../lib/supabase'
import type { BroodTrap } from '../lib/trap'
import type { Colony, Harvest, Inspection, MiteCount, MiteTreatment, QueenChange } from '../lib/types'
import { Button, Check, ErrorBox, Loading, Modal, Select, useAction, useForm } from '../components/ui'

/** Zeichnet ein Bild verkleinert als JPG; damit passt jedes Format ins PDF und die Datei bleibt klein */
async function toJpeg(src: string, max: number) {
  const img = new Image()
  img.src = src
  await img.decode()
  const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(img.naturalWidth * scale)
  canvas.height = Math.round(img.naturalHeight * scale)
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', 0.8)
}

/** Lädt alle Einträge seitenweise, weil Supabase höchstens 1000 Zeilen pro Abfrage liefert */
async function loadAll<T>(table: string, column: string, ids: string[], year: string): Promise<T[]> {
  const rows: T[] = []
  for (let i = 0; i < ids.length; i += 50) {
    for (let from = 0; ; from += 1000) {
      let query = supabase.from(table).select('*').in('colony_id', ids.slice(i, i + 50))
      if (year) query = query.gte(column, `${year}-01-01`).lte(column, `${year}-12-31`)
      const page = await q<T[]>(query.order(column, { ascending: false }).order('id').range(from, from + 999))
      rows.push(...page)
      if (page.length < 1000) break
    }
  }
  return rows
}

export function PdfExport({ colonies, family, owner, onClose }: { colonies: Colony[]; family: Colony[]; owner?: string; onClose: () => void }) {
  const { me } = useMe()
  const { f, set } = useForm({ year: '', inspections: true, harvests: true, photos: false })
  const { busy, error, run } = useAction()
  const [file, setFile] = useState<{ name: string; blob: Blob; missing: number } | null>(null)
  const ids = colonies.map((c) => c.id)
  // Nur Jahre anbieten, zu denen es Einträge geben kann
  const years = useLoad(async () => {
    const first = async (table: string, column: string) =>
      (await q<Record<string, string>[]>(supabase.from(table).select(column).in('colony_id', ids.slice(0, 100)).order(column).limit(1)))[0]?.[column]
    const found = [await first('hive_inspections', 'inspected_on'), await first('honey_harvests', 'harvested_on'), await first('mite_counts', 'counted_on'), await first('queen_changes', 'changed_on'), await first('brood_traps', 'started_on'), await first('mite_treatments', 'treated_on')].filter(Boolean).map((d) => Number(d!.slice(0, 4)))
    const now = new Date().getFullYear()
    const start = Math.min(now, ...found)
    return Array.from({ length: now - start + 1 }, (_, i) => String(now - i))
  }, [])

  const create = () => run(async () => {
    if (!f.inspections && !f.harvests) throw new UserError('Wähle mindestens Durchsichten oder Ernten aus.')
    const [{ buildHivePdf }, inspections, harvests, sites, mites, queens, traps, treatments] = await Promise.all([
      import('../lib/hivePdf'),
      f.inspections ? loadAll<Inspection>('hive_inspections', 'inspected_on', ids, f.year) : [],
      f.harvests ? loadAll<Harvest>('honey_harvests', 'harvested_on', ids, f.year) : [],
      loadApiaries(me.id),
      f.inspections ? loadAll<MiteCount>('mite_counts', 'counted_on', ids, f.year) : [],
      f.inspections ? loadAll<QueenChange>('queen_changes', 'changed_on', ids, f.year) : [],
      f.inspections ? loadAll<BroodTrap>('brood_traps', 'started_on', ids, f.year) : [],
      f.inspections ? loadAll<MiteTreatment>('mite_treatments', 'treated_on', ids, f.year) : [],
    ])
    const photos = new Map<string, string>()
    let missing = 0
    if (f.photos) {
      for (const path of inspections.flatMap((i) => i.photos)) {
        // Ein einzelnes fehlendes Foto soll den Export nicht verhindern
        try {
          const url = URL.createObjectURL(await q<Blob>(supabase.storage.from('hive-photos').download(path)))
          try { photos.set(path, await toJpeg(url, 700)) } finally { URL.revokeObjectURL(url) }
        } catch { missing++ }
      }
    }
    const bytes = await buildHivePdf({
      colonies, inspections, harvests, mites, queens, traps, treatments, photos, owner: owner ?? me.full_name, period: f.year || 'Alle Einträge',
      sites: new Map(sites.map((s) => [s.id, s.name])),
      names: new Map(family.map((c) => [c.id, c.name])), show: { inspections: f.inspections, harvests: f.harvests },
      logo: await toJpeg(LOGO_URL, 240).catch(() => null),
    })
    const title = colonies.length === 1 ? `Stockkarte_${colonies[0].name}` : 'Stockkarten'
    const name = `${`${title}_${f.year || isoDay()}`.replace(/[^\p{L}\d]+/gu, '_')}.pdf`
    setFile({ name, blob: new Blob([bytes as BlobPart], { type: 'application/pdf' }), missing })
  }, true)

  return (
    <Modal title={colonies.length === 1 ? 'Stockkarte als PDF' : `${colonies.length} Stockkarten als PDF`} onClose={() => { if (!busy) onClose() }}>
      {file ? (
        <div className="grid gap-4">
          <p className="flex items-center gap-3 rounded-xl bg-leaf-soft p-4 font-bold text-leaf">
            <LuFileText className="size-7 shrink-0" aria-hidden /> <span className="min-w-0 [overflow-wrap:anywhere]">{file.name} ist fertig.</span>
          </p>
          {file.missing > 0 && <p className="text-ink-soft">{file.missing === 1 ? 'Ein Foto konnte' : `${file.missing} Fotos konnten`} nicht geladen werden und {file.missing === 1 ? 'fehlt' : 'fehlen'} im PDF.</p>}
          {error && <ErrorBox text={error} />}
          <Button full busy={busy} onClick={() => run(() => saveFile(file.name, file.blob), true)}><LuDownload className="size-5" /> Speichern</Button>
          {canShare(file.name, file.blob) && <Button full variant="soft" disabled={busy} onClick={() => run(() => shareFile(file.name, file.blob), true)}><LuShare2 className="size-5" /> Teilen</Button>}
          <Button variant="ghost" disabled={busy} onClick={() => setFile(null)}>Auswahl ändern</Button>
        </div>
      ) : (
        <div className="grid gap-4">
          {years.loading && !years.data ? <Loading /> : <Select label="Zeitraum" options={years.data ?? []} empty="Alle Einträge" value={f.year} onChange={set('year')} disabled={busy} />}
          <div>
            <p className="font-bold">Inhalt</p>
            <Check label="Durchsichten" checked={f.inspections} onChange={set('inspections')} />
            <Check label="Honigernten" checked={f.harvests} onChange={set('harvests')} />
            {f.inspections && <Check label="Fotos der Durchsichten" checked={f.photos} onChange={set('photos')} />}
          </div>
          {error && <ErrorBox text={error} />}
          <Button full busy={busy} onClick={create}>{busy ? 'PDF wird erstellt …' : 'PDF erstellen'}</Button>
        </div>
      )}
    </Modal>
  )
}
