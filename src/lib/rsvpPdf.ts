// Teilnehmerliste zu einem Termin als PDF, mit Platz für die Unterschrift. Wird erst beim Export geladen.
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib'
import type { PDFFont, PDFPage } from 'pdf-lib'
import { fmtDate, isoDay } from './format'
import type { ClubEvent } from './types'

const W = 595.28, H = 841.89, M = 48, BOTTOM = 60, ROW = 26
const INK = rgb(0.098, 0.18, 0.059), SOFT = rgb(0.33, 0.38, 0.25), GOLD = rgb(0.863, 0.706, 0.353), PALE = rgb(0.98, 0.965, 0.915)

export async function buildRsvpPdf(d: { event: ClubEvent; club: string; yes: string[]; no: string[]; open: string[] }) {
  const pdf = await PDFDocument.create()
  pdf.setTitle(`Teilnehmerliste ${d.event.title}`)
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
  let page!: PDFPage, y = 0
  const newPage = () => { page = pdf.addPage([W, H]); y = H - M }
  const need = (h: number) => { if (y - h < BOTTOM) newPage() }
  newPage()
  page.drawText(fit(d.club, font, 10.5, W - 2 * M), { x: M, y: y - 10, size: 10.5, font, color: SOFT }); y -= 32
  page.drawText(fit(d.event.title, bold, 20, W - 2 * M), { x: M, y: y - 6, size: 20, font: bold, color: INK }); y -= 26
  const when = `${fmtDate(d.event.event_date)}${d.event.event_time ? `, ${d.event.event_time.slice(0, 5)} Uhr` : ''}`
  for (const t of [when, d.event.location ?? '']) if (t) { page.drawText(fit(t, font, 12, W - 2 * M), { x: M, y: y - 6, size: 12, font, color: INK }); y -= 17 }
  y -= 14
  const head = (title: string, columns: boolean) => {
    need(ROW * 2 + 10)
    page.drawRectangle({ x: M, y: y - 20, width: W - 2 * M, height: 24, color: PALE })
    page.drawText(title, { x: M + 6, y: y - 12, size: 12, font: bold, color: INK })
    if (columns) page.drawText('Unterschrift', { x: M + 270, y: y - 12, size: 12, font: bold, color: INK })
    y -= 24
  }
  const list = (title: string, names: string[], sign: boolean, extra = 0) => {
    head(`${title} (${names.length})`, sign)
    ;[...names, ...Array<string>(extra).fill('')].forEach((name, i) => {
      if (y - ROW < BOTTOM) { newPage(); head(`${title}, Fortsetzung`, sign) }
      page.drawText(`${i + 1}.`, { x: M + 6, y: y - 17, size: 11, font, color: SOFT })
      if (name) page.drawText(fit(name, font, 11.5, sign ? 220 : W - 2 * M - 50), { x: M + 34, y: y - 17, size: 11.5, font, color: INK })
      y -= ROW
      page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.6, color: GOLD })
    })
    y -= 18
  }
  list('Zugesagt', d.yes, true, 5) // ein paar leere Zeilen für alle, die ohne Zusage kommen
  if (d.open.length) list('Noch keine Antwort', d.open, false)
  if (d.no.length) list('Abgesagt', d.no, false)
  const pages = pdf.getPages()
  pages.forEach((p, i) => {
    p.drawText(`Stand ${fmtDate(isoDay())}`, { x: M, y: 30, size: 9, font, color: SOFT })
    const s = `Seite ${i + 1} von ${pages.length}`
    p.drawText(s, { x: W - M - font.widthOfTextAtSize(s, 9), y: 30, size: 9, font, color: SOFT })
  })
  return pdf.save()
}
