import { saveFile } from './saveFile'

export function downloadCsv(name: string, rows: (string | number)[][]) {
  const cell = (v: string | number) => {
    let s = typeof v === 'number' ? String(v).replace('.', ',') : v
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}` // Schutz vor Formeln in Excel
    return `"${s.replace(/"/g, '""')}"`
  }
  // Semikolon und BOM: So öffnet das deutsche Excel die Datei direkt richtig.
  const text = '\uFEFF' + rows.map((r) => r.map(cell).join(';')).join('\r\n')
  return saveFile(name, new Blob([text], { type: 'text/csv;charset=utf-8' }))
}
