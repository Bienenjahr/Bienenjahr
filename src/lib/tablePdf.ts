// Einfache Tabelle als PDF im Querformat (Honigbuch, Einnahmen). Wird erst beim Export geladen.
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib'
import type { PDFFont, PDFPage } from 'pdf-lib'
import { fmtDate, isoDay } from './format'

export interface TableDoc { title: string; sub: string[]; columns: { label: string; width: number; right?: boolean }[]; rows: string[][]; total?: string[] }
const W = 841.89, H = 595.28, M = 40, BOTTOM = 52, ROW = 22
const INK = rgb(0.098, 0.18, 0.059), SOFT = rgb(0.33, 0.38, 0.25), GOLD = rgb(0.863, 0.706, 0.353), PALE = rgb(0.98, 0.965, 0.915)

export async function buildTablePdf(d: TableDoc) {
  const pdf = await PDFDocument.create()
  pdf.setTitle(d.title)
  pdf.setLanguage('de-DE')
  const font = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const charset = new Set(font.getCharacterSet())
  const clean = (s: string) => [...s.normalize('NFC').replace(/\s+/g, ' ')].filter((c) => charset.has(c.codePointAt(0)!)).join('')
  const fit = (s: string, f: PDFFont, size: number, width: number) => {
    let t = clean(s)
    if (f.widthOfTextAtSize(t, size) <= width) return t
    while (t && f.widthOfTextAtSize(`${t}...`, size) > width) t = t.slice(0, -1)
    return `${t}...`
  }
  const scale = (W - 2 * M) / d.columns.reduce((n, c) => n + c.width, 0)
  let page!: PDFPage, y = 0
  const line = (cells: string[], f: PDFFont) => {
    let x = M
    d.columns.forEach((c, i) => {
      const w = c.width * scale, t = fit(cells[i] ?? '', f, 10, w - 10)
      page.drawText(t, { x: c.right ? x + w - 5 - f.widthOfTextAtSize(t, 10) : x + 5, y: y - 15, size: 10, font: f, color: INK })
      x += w
    })
    y -= ROW
  }
  const head = () => { page.drawRectangle({ x: M, y: y - ROW, width: W - 2 * M, height: ROW, color: PALE }); line(d.columns.map((c) => c.label), bold) }
  const newPage = () => { page = pdf.addPage([W, H]); y = H - M }
  newPage()
  page.drawText(fit(d.title, bold, 20, W - 2 * M), { x: M, y: y - 16, size: 20, font: bold, color: INK }); y -= 34
  for (const t of d.sub) { page.drawText(fit(t, font, 11, W - 2 * M), { x: M, y: y - 8, size: 11, font, color: SOFT }); y -= 16 }
  y -= 8
  head()
  for (const row of d.rows) {
    if (y - ROW < BOTTOM) { newPage(); head() }
    line(row, font)
    page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.5, color: GOLD })
  }
  if (d.total) { if (y - ROW < BOTTOM) newPage(); line(d.total, bold) }
  const pages = pdf.getPages()
  pages.forEach((p, i) => {
    p.drawText(`Stand ${fmtDate(isoDay())}`, { x: M, y: 28, size: 9, font, color: SOFT })
    const s = `Seite ${i + 1} von ${pages.length}`
    p.drawText(s, { x: W - M - font.widthOfTextAtSize(s, 9), y: 28, size: 9, font, color: SOFT })
  })
  return pdf.save()
}
