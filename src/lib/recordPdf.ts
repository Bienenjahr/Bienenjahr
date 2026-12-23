// Bestandsbuch als PDF im Querformat. Wird erst beim Export geladen.
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib'
import type { PDFFont, PDFPage } from 'pdf-lib'
import { fmtDate, fmtNum, isoDay } from './format'
import { placed } from './recordBook'
import type { BookRow } from './recordBook'

const W = 841.89, H = 595.28, M = 36, BOTTOM = 44, SIZE = 8.5, LINE = 11.5
const INK = rgb(0.098, 0.18, 0.059), SOFT = rgb(0.33, 0.38, 0.25), GOLD = rgb(0.863, 0.706, 0.353), PALE = rgb(0.98, 0.965, 0.915)
const COLS: [string, number][] = [['Datum', 72], ['Mittel', 135], ['Menge je Volk', 62], ['Behandelte Völker', 170], ['Anwendung', 78], ['Wartezeit', 48], ['Charge', 58], ['Bezogen von', 78], ['Anwender', 68]]

export async function buildRecordPdf(d: { rows: BookRow[]; keeper: string; vetNumber: string | null; period: string; sites: Map<string, string>; nameOf: (id: string | null) => string }) {
  const pdf = await PDFDocument.create()
  pdf.setTitle('Bestandsbuch Varroabehandlungen')
  pdf.setLanguage('de-DE')
  const font = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const charset = new Set(font.getCharacterSet())
  const clean = (s: string) => [...s.normalize('NFC').replace(/\s+/g, ' ').replace(/−/g, '-')].filter((c) => charset.has(c.codePointAt(0)!)).join('')
  const wrap = (s: string, f: PDFFont, width: number) => {
    const out: string[] = []
    let line = ''
    for (let word of clean(s).split(' ')) {
      while (f.widthOfTextAtSize(word, SIZE) > width) {
        let n = word.length - 1
        while (n > 1 && f.widthOfTextAtSize(word.slice(0, n), SIZE) > width) n--
        if (line) { out.push(line); line = '' }
        out.push(word.slice(0, n)); word = word.slice(n)
      }
      const next = line ? `${line} ${word}` : word
      if (f.widthOfTextAtSize(next, SIZE) > width) { out.push(line); line = word } else line = next
    }
    return [...out, line]
  }
  let page!: PDFPage, y = 0
  const head = () => {
    page.drawRectangle({ x: M, y: y - 16, width: W - 2 * M, height: 18, color: PALE })
    let x = M
    for (const [t, w] of COLS) { page.drawText(clean(t), { x: x + 3, y: y - 10, size: SIZE, font: bold, color: INK }); x += w }
    y -= 20
  }
  const newPage = () => { page = pdf.addPage([W, H]); y = H - M }
  newPage()
  page.drawText('Bestandsbuch: Behandlungen gegen Varroa', { x: M, y: y - 16, size: 17, font: bold, color: INK })
  y -= 34
  for (const t of [`Tierhalter: ${d.keeper || 'ohne Namen'}${d.vetNumber ? `, Nummer beim Veterinäramt: ${d.vetNumber}` : ''}`, `Zeitraum: ${d.period}`]) { page.drawText(clean(t), { x: M, y, size: 10.5, font, color: INK }); y -= 15 }
  y -= 4
  head()
  if (!d.rows.length) page.drawText('Keine Behandlungen in diesem Zeitraum.', { x: M + 3, y: y - 10, size: 10, font, color: SOFT })
  for (const r of d.rows) {
    const cells = [
      fmtDate(r.from) + (r.to && r.to !== r.from ? ` bis ${fmtDate(r.to)}` : ''), r.product + (r.note ? ` (${r.note})` : ''), r.amount === null ? '–' : `${fmtNum(r.amount, 2)} ${r.unit}`,
      `${r.colonies.length} ${r.colonies.length === 1 ? 'Volk' : 'Völker'}: ${placed(r.colonies, d.sites)}`, r.method ?? '–', r.waiting === null ? '–' : `${r.waiting} Tage`, r.batch ?? '–', r.supplier ?? '–', d.nameOf(r.by),
    ].map((t, i) => wrap(t, font, COLS[i][1] - 6))
    const lines = Math.max(...cells.map((c) => c.length))
    if (y - Math.min(lines, 4) * LINE < BOTTOM) { newPage(); head() }
    for (let i = 0; i < lines; i++) {
      if (y - LINE < BOTTOM) { newPage(); head() }
      let x = M
      cells.forEach((c, k) => { if (c[i]) page.drawText(c[i], { x: x + 3, y: y - SIZE, size: SIZE, font, color: INK }); x += COLS[k][1] })
      y -= LINE
    }
    y -= 3
    page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.6, color: GOLD })
    y -= 4
  }
  const pages = pdf.getPages()
  pages.forEach((p, i) => {
    p.drawText(`Stand ${fmtDate(isoDay())}`, { x: M, y: 24, size: 8.5, font, color: SOFT })
    const s = `Seite ${i + 1} von ${pages.length}`
    p.drawText(s, { x: W - M - font.widthOfTextAtSize(s, 8.5), y: 24, size: 8.5, font, color: SOFT })
  })
  return pdf.save()
}
