// Baut die Stockkarte als PDF (A4). Wird erst beim Export geladen, weil pdf-lib recht groß ist.
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib'
import type { PDFFont, PDFImage, PDFPage } from 'pdf-lib'
import { changeText } from './changes'
import { fmtDate, fmtKg, fmtNum, isoDay } from './format'
import { ACIDS, BROOD, FORMATION, insertsOf, REASONS, STRENGTH, SWARM, TEMPER } from './types'
import { trapFinished, trapSteps } from './trap'
import type { BroodTrap } from './trap'
import type { Colony, Harvest, Inspection, MiteCount, MiteTreatment, QueenChange } from './types'

export interface HivePdfInput {
  colonies: Colony[]
  inspections: Inspection[]
  harvests: Harvest[]
  mites: MiteCount[]
  queens: QueenChange[]
  traps: BroodTrap[]
  treatments: MiteTreatment[]
  names: Map<string, string>
  sites: Map<string, string>
  owner: string
  period: string
  show: { inspections: boolean; harvests: boolean }
  logo: string | null
  photos: Map<string, string>
}

const W = 595.28, H = 841.89, M = 48, BOTTOM = 56
const INK = rgb(0.098, 0.18, 0.059), SOFT = rgb(0.33, 0.38, 0.25), GOLD = rgb(0.863, 0.706, 0.353), PALE = rgb(0.98, 0.965, 0.915)

interface TextStyle { x?: number; size?: number; f?: PDFFont; color?: ReturnType<typeof rgb>; width?: number; gap?: number }

export async function buildHivePdf(d: HivePdfInput): Promise<Uint8Array> {
  const pdf = await PDFDocument.create()
  pdf.setTitle(d.colonies.length === 1 ? `Stockkarte ${d.colonies[0].name}` : 'Stockkarten')
  pdf.setLanguage('de-DE')
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const logo = d.logo ? await pdf.embedJpg(d.logo) : null
  const charset = new Set(font.getCharacterSet())
  // Die eingebaute Schrift kennt keine Emojis: Unbekanntes wird weggelassen, statt den Export abzubrechen.
  const clean = (s: string) => [...s.normalize('NFC').replace(/\t/g, ' ').replace(/[\u00a0\u202f]/g, ' ').replace(/−/g, '-')].filter((c) => c === '\n' || charset.has(c.codePointAt(0)!)).join('')

  let page: PDFPage
  let y = 0
  const newPage = () => { page = pdf.addPage([W, H]); y = H - M }
  const need = (h: number) => { if (y - h < BOTTOM) newPage() }
  const wrap = (text: string, f: PDFFont, size: number, width: number) => {
    const out: string[] = []
    for (const para of clean(text).replace(/\r/g, '').split('\n')) {
      let line = ''
      for (let word of para.split(' ')) {
        while (f.widthOfTextAtSize(word, size) > width) { // sehr lange Wörter hart trennen
          let n = word.length - 1
          while (n > 1 && f.widthOfTextAtSize(word.slice(0, n), size) > width) n--
          if (line) { out.push(line); line = '' }
          out.push(word.slice(0, n)); word = word.slice(n)
        }
        const next = line ? `${line} ${word}` : word
        if (f.widthOfTextAtSize(next, size) > width) { out.push(line); line = word } else line = next
      }
      out.push(line)
    }
    return out
  }
  const text = (s: string, { x = M, size = 10.5, f = font, color = INK, width = W - M - x, gap = 4 }: TextStyle = {}) => {
    for (const line of wrap(s, f, size, width)) {
      need(size + gap)
      y -= size
      page.drawText(line, { x, y, size, font: f, color })
      y -= gap
    }
  }
  /** Beschriftung links, Wert rechts, mehrzeilig */
  const row = (label: string, value: string | number | null | undefined | false) => {
    if (value === null || value === undefined || value === false || value === '') return
    const lines = wrap(String(value), font, 10.5, W - 2 * M - 130)
    lines.forEach((line, i) => {
      need(15)
      y -= 10.5
      if (i === 0) page.drawText(clean(label), { x: M, y, size: 10.5, font, color: SOFT })
      page.drawText(line, { x: M + 130, y, size: 10.5, font, color: INK })
      y -= 4.5
    })
  }
  const heading = (s: string) => {
    need(60)
    y -= 16
    text(s, { size: 14, f: bold })
    page.drawLine({ start: { x: M, y: y + 1 }, end: { x: W - M, y: y + 1 }, thickness: 1.5, color: GOLD })
    y -= 7
  }
  const dateBar = (s: string) => {
    need(70) // Datum nie allein am Seitenende stehen lassen
    y -= 6
    page.drawRectangle({ x: M, y: y - 18, width: W - 2 * M, height: 20, color: PALE })
    page.drawText(clean(s), { x: M + 6, y: y - 12.5, size: 11.5, font: bold, color: INK })
    y -= 25
  }
  const pictures = async (paths: string[]) => {
    const images: PDFImage[] = []
    for (const p of paths) { const src = d.photos.get(p); if (src) images.push(await pdf.embedJpg(src)) }
    const h = 105
    let x = M
    if (images.length) { need(h + 8); y -= h + 4 }
    for (const img of images) {
      const s = Math.min(h / img.height, (W - 2 * M) / img.width)
      if (x + img.width * s > W - M) { x = M; need(h + 8); y -= h + 8 }
      page!.drawImage(img, { x, y, width: img.width * s, height: img.height * s })
      x += img.width * s + 8
    }
    if (images.length) y -= 6
  }

  for (const c of d.colonies) {
    newPage()
    if (logo) page!.drawImage(logo, { x: W - M - 58, y: H - M - 48, width: 58, height: 58 })
    y += 4
    text('Stockkarte', { size: 11, color: SOFT, width: 400 })
    text(c.name, { size: 24, f: bold, width: W - 2 * M - 75, gap: 6 })
    y = Math.min(y, H - M - 54)
    row('Imkerei', d.owner)
    row('Zeitraum', d.period)
    row('Status', c.status === 'active' ? 'Aktiv' : `Archiviert am ${fmtDate(c.archived_at)}, ${REASONS[c.archive_reason ?? ''] ?? 'ohne Grund'}`)
    row('Standort', c.apiary_id && d.sites.get(c.apiary_id))
    row('Zargen', c.boxes)
    row('Honigräume', c.honey_supers)
    row('Eingelegt', insertsOf(c).join(', '))
    row('Königinnenjahr', c.queen_year ?? 'unbekannt')
    row('Bildung', (c.is_split || c.promoted_on) && (c.formation_type ? `Ableger, ${FORMATION[c.formation_type]}` : 'Ableger'))
    row('Muttervolk', c.parent_colony_id && d.names.get(c.parent_colony_id))

    if (d.show.harvests) {
      heading('Honigernte')
      const list = d.harvests.filter((h) => h.colony_id === c.id)
      if (!list.length) text('Keine Einträge in diesem Zeitraum.', { color: SOFT })
      else {
        const cols: [string, number][] = [['Datum', 0], ['Menge', 75], ['Sorte / Tracht', 150], ['Wasser', 330], ['Waben', 390], ['Honigräume', 435]]
        const head = () => { y -= 9.5; cols.forEach(([t, x]) => page!.drawText(clean(t), { x: M + x, y, size: 9.5, font: bold, color: SOFT })); y -= 6 }
        need(40); head()
        for (const h of list) {
          const kind = wrap(h.honey_type ?? '–', font, 10.5, 172)
          if (y - kind.length * 15 < BOTTOM) { newPage(); head() }
          y -= 10.5
          const cells = [fmtDate(h.harvested_on), fmtKg(h.amount_kg), '', h.water_content === null ? '–' : `${fmtNum(h.water_content, 1)} %`, String(h.harvested_combs ?? '–'), String(h.harvested_supers ?? '–')]
          cells.forEach((t, i) => page!.drawText(clean(t), { x: M + cols[i][1], y, size: 10.5, font, color: INK }))
          kind.forEach((t, i) => page!.drawText(t, { x: M + 150, y: y - i * 14, size: 10.5, font, color: INK }))
          y -= 4.5 + (kind.length - 1) * 14
        }
        const years = new Map<string, number>()
        list.forEach((h) => years.set(h.harvested_on.slice(0, 4), (years.get(h.harvested_on.slice(0, 4)) ?? 0) + h.amount_kg))
        y -= 4
        for (const [year, kg] of years) text(`Summe ${year}: ${fmtKg(kg)}`, { f: bold })
      }
    }
    if (d.show.inspections) {
      const queens = d.queens.filter((x) => x.colony_id === c.id), mites = d.mites.filter((x) => x.colony_id === c.id)
      if (queens.length) {
        heading('Umweiselungen')
        queens.forEach((x) => row(fmtDate(x.changed_on), [x.queen_year ? `Königin ${x.queen_year}` : 'Königin, Jahr unbekannt', x.origin, x.note].filter(Boolean).join(', ')))
      }
      const treatments = d.treatments.filter((x) => x.colony_id === c.id)
      if (treatments.length) {
        heading('Varroabehandlungen')
        treatments.forEach((x) => row(`${fmtDate(x.treated_on)}${x.ended_on && x.ended_on !== x.treated_on ? ` bis ${fmtDate(x.ended_on)}` : ''}`, [`${ACIDS[x.kind].name}: ${x.product}`, `${fmtNum(x.amount, 2)} ${x.unit}`, x.method,
          x.waiting_days !== null && `Wartezeit ${x.waiting_days} Tage`, x.batch && `Charge ${x.batch}`, x.supplier && `bezogen von ${x.supplier}`, x.note].filter(Boolean).join(', ')))
      }
      const traps = d.traps.filter((x) => x.colony_id === c.id)
      if (traps.length) {
        heading('Bannwabenverfahren')
        traps.forEach((x) => row(fmtDate(x.started_on), `${x.combs} Bannwaben, geplant bis ${fmtDate(trapSteps(x.started_on, x.combs)[x.combs + 1].date)}, ${trapFinished(x) ? 'abgeschlossen' : 'nicht abgeschlossen'}`))
      }
      if (mites.length) {
        heading('Milbenzählungen')
        mites.forEach((x) => row(fmtDate(x.counted_on), `${fmtNum(x.mites / x.days, 1)} pro Tag (${x.mites} Milben in ${x.days} ${x.days === 1 ? 'Tag' : 'Tagen'})${x.note ? `, ${x.note}` : ''}`))
      }
      heading('Durchsichten')
      const list = d.inspections.filter((i) => i.colony_id === c.id)
      if (!list.length) text('Keine Einträge in diesem Zeitraum.', { color: SOFT })
      for (const i of list) {
        const changes = (dir: 'in' | 'out') => i.changes.filter((x) => x.dir === dir).map(changeText).join(', ')
        dateBar(fmtDate(i.inspected_on))
        row('Wetter', i.weather)
        row('Weiselzustand', [i.queen_seen && 'Königin gesehen', i.eggs_seen && 'Stifte', i.brood_seen && 'Brut'].filter(Boolean).join(', '))
        row('Brutbild', i.brood_pattern && BROOD[i.brood_pattern])
        row('Futtervorrat', i.food_stores_kg !== null && fmtKg(i.food_stores_kg))
        row('Volksstärke', i.colony_strength && STRENGTH[i.colony_strength])
        row('Besetzte Waben', i.comb_occupancy)
        row('Sanftmut', i.temperament && TEMPER[i.temperament])
        row('Schwarmstimmung', i.swarm_mood && SWARM[i.swarm_mood])
        row('Varroa', i.varroa_per_day !== null && `${fmtNum(i.varroa_per_day, 1)} Milben pro Tag`)
        row('Behandlung', i.varroa_treatment)
        row('Hinzugefügt', changes('in'))
        row('Entnommen', changes('out'))
        row('Maßnahmen', i.actions)
        row('Notizen', i.notes)
        await pictures(i.photos)
      }
    }
  }
  const pages = pdf.getPages()
  pages.forEach((p, i) => {
    p.drawText(`Stand ${fmtDate(isoDay())}`, { x: M, y: 30, size: 9, font, color: SOFT })
    const s = `Seite ${i + 1} von ${pages.length}`
    p.drawText(s, { x: W - M - font.widthOfTextAtSize(s, 9), y: 30, size: 9, font, color: SOFT })
  })
  return pdf.save()
}
