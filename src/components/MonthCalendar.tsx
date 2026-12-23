import type { ReactNode } from 'react'
import { LuChevronLeft, LuChevronRight } from 'react-icons/lu'
import { fmtDate, isoDay } from '../lib/format'
import { Button, Card, cx } from './ui'

const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember']
export const firstOfMonth = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1)
/** Erster und letzter Tag des Monats als Datum für die Abfrage */
export const monthRange = (month: Date) => ({ from: isoDay(month), until: isoDay(new Date(month.getFullYear(), month.getMonth() + 1, 0)) })

/** Monatsblatt. `about` liefert je Tag die Ansage für Screenreader und auf Wunsch Zusätzliches unter der Zahl. */
export function MonthCalendar({ month, onMonth, day, onDay, about }: {
  month: Date; onMonth: (m: Date) => void; day: string | null; onDay: (day: string | null) => void
  about: (iso: string) => { label: string; extra?: ReactNode } | null
}) {
  const { from, until } = monthRange(month), today = isoDay()
  const move = (by: number) => { onDay(null); onMonth(new Date(month.getFullYear(), month.getMonth() + by, 1)) }
  return (
    <Card className="px-2!">
      <div className="flex items-center">
        <Button variant="ghost" className="px-0!" label="Voriger Monat" onClick={() => move(-1)}><LuChevronLeft className="size-6" /></Button>
        <h2 className="flex-1 text-center text-xl font-extrabold" aria-live="polite">{MONTHS[month.getMonth()]} {month.getFullYear()}</h2>
        <Button variant="ghost" className="px-0!" label="Nächster Monat" onClick={() => move(1)}><LuChevronRight className="size-6" /></Button>
      </div>
      <div className="grid grid-cols-7 text-center">
        {['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((d) => <span key={d} className="py-1 text-sm font-bold text-ink-soft">{d}</span>)}
        {Array.from({ length: (month.getDay() + 6) % 7 }, (_, i) => <span key={`x${i}`} />)}
        {Array.from({ length: Number(until.slice(8)) }, (_, i) => {
          const iso = `${from.slice(0, 8)}${String(i + 1).padStart(2, '0')}`, info = about(iso)
          return (
            <button key={iso} type="button" aria-pressed={day === iso} onClick={() => onDay(day === iso ? null : iso)}
              aria-label={`${fmtDate(iso)}${info ? `, ${info.label}` : ''}`}
              className={cx('m-0.5 flex min-h-12 flex-col items-center justify-center rounded-xl', info ? 'bg-honey-300 font-extrabold' : 'hover:bg-honey-100', iso === today && 'ring-2 ring-ink', day === iso && 'bg-ink text-honey-50')}>
              {i + 1}{info?.extra}
            </button>
          )
        })}
      </div>
    </Card>
  )
}
