import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'
import { fmtDate, fmtNum } from '../lib/format'
import { limitAt } from '../lib/varroa'
import type { Colony } from '../lib/types'
import type { MitePoint, Treatment } from '../lib/varroa'

const DAY = 864e5
const time = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)))
const MONTHS = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez']
const H = 240, TOP = 26, BOTTOM = 28, LEFT = 36, RIGHT = 14

/** Glatte Einteilung der Achse mit etwa vier Schritten */
function scale(max: number) {
  const raw = Math.max(max, 1) / 4
  const base = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * base).find((s) => s >= raw)!
  const top = Math.ceil(Math.max(max, 1) / step) * step
  return { top, ticks: Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step) }
}

/** Milbenfall pro Tag über die Zeit, mit Richtwert je Monat und markierten Behandlungen */
export function MiteChart({ colony, points, treatments, from }: { colony: Colony; points: MitePoint[]; treatments: Treatment[]; from: string }) {
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(320)
  const [active, setActive] = useState<number | null>(null)
  useEffect(() => {
    const watch = new ResizeObserver(([e]) => setWidth(Math.max(240, Math.round(e.contentRect.width))))
    watch.observe(box.current!)
    return () => watch.disconnect()
  }, [])
  useEffect(() => setActive(null), [points])

  const now = Date.now()
  let start = Math.max(time(from), Math.min(time(points[0].date), ...treatments.map((t) => time(t.date))) - 7 * DAY)
  let end = Math.max(now, time(points[points.length - 1].date) + 3 * DAY)
  if (end - start < 60 * DAY) start = end - 60 * DAY
  const highest = Math.max(...points.map((p) => p.value))
  // Der Richtwert eines Monats, sofern er zu den Messwerten passt und die Kurve nicht plattdrückt
  const limits: { a: number; b: number; value: number }[] = []
  for (let d = new Date(start); ;) {
    const a = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1), b = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)
    if (a >= end) break
    const value = limitAt(colony, d.getUTCFullYear(), d.getUTCMonth())?.[1]
    if (value !== undefined && highest >= value * 0.3) {
      const prev = limits[limits.length - 1]
      if (prev && prev.value === value && prev.b === a) prev.b = b
      else limits.push({ a, b, value })
    }
    d = new Date(b)
  }
  const { top, ticks } = scale(Math.max(highest, ...limits.map((l) => l.value)) * 1.05)
  const x = (t: number) => LEFT + ((Math.min(end, Math.max(start, t)) - start) / (end - start)) * (width - LEFT - RIGHT)
  const y = (v: number) => TOP + (1 - v / top) * (H - TOP - BOTTOM)

  // Monatsbeschriftung so dicht, wie sie lesbar bleibt
  const months: { t: number; label: string }[] = []
  const span = (end - start) / (30.4 * DAY)
  const every = [1, 2, 3, 6, 12, 24, 60].find((n) => (span / n) * 46 <= width - LEFT - RIGHT) ?? 120
  const first = new Date(start)
  for (let i = first.getUTCFullYear() * 12 + first.getUTCMonth() + 1; ; i++) {
    const t = Date.UTC(Math.floor(i / 12), i % 12, 1)
    if (t > end) break
    if (i % every === 0) months.push({ t, label: every >= 12 ? String(Math.floor(i / 12)) : i % 12 === 0 ? `${MONTHS[0]} ${String(Math.floor(i / 12)).slice(2)}` : MONTHS[i % 12] })
  }

  const pick = (e: PointerEvent<SVGSVGElement>) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left
    setActive(points.reduce((best, p, i) => (Math.abs(x(time(p.date)) - px) < Math.abs(x(time(points[best].date)) - px) ? i : best), 0))
  }
  const key = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    setActive((i: number | null) => Math.min(points.length - 1, Math.max(0, (i ?? points.length) + (e.key === 'ArrowLeft' ? -1 : 1))))
  }
  const p = active === null ? null : points[active]
  const last = points[points.length - 1]
  const path = points.map((pt, i) => `${i ? 'L' : 'M'}${x(time(pt.date)).toFixed(1)} ${y(pt.value).toFixed(1)}`).join('')
  const shown = treatments.filter((t) => time(t.date) >= start)
  return (
    <figure>
      <div ref={box} className="relative">
        <svg width={width} height={H} className="block max-w-full touch-pan-y select-none rounded-lg" role="img" tabIndex={0} onKeyDown={key} onPointerMove={pick} onPointerDown={pick}
          onPointerLeave={(e: PointerEvent) => { if (e.pointerType === 'mouse') setActive(null) }} onBlur={() => setActive(null)}
          aria-label={`Varroa-Verlauf mit ${points.length} Messwerten. Zuletzt ${fmtNum(last.value, 1)} Milben pro Tag am ${fmtDate(last.date)}. Mit den Pfeiltasten durch die Werte gehen.`}>
          <text x={0} y={12} className="fill-ink-soft text-xs">Milben pro Tag</text>
          {ticks.map((t) => (
            <g key={t}><line x1={LEFT} x2={width - RIGHT} y1={y(t)} y2={y(t)} className={t === 0 ? 'stroke-honey-300' : 'stroke-honey-100'} /><text x={LEFT - 8} y={y(t) + 4} textAnchor="end" className="fill-ink-soft text-xs">{fmtNum(t, 2)}</text></g>
          ))}
          {months.map((m) => <text key={m.t} x={x(m.t)} y={H - 8} textAnchor={x(m.t) > width - 30 ? 'end' : 'middle'} className="fill-ink-soft text-xs">{m.label}</text>)}
          {shown.map((t) => (
            <g key={t.id}><line x1={x(time(t.date))} x2={x(time(t.date))} y1={TOP} y2={H - BOTTOM} strokeDasharray="2 4" className="stroke-honey-500" strokeWidth={1.5} />
              <path d={`M${x(time(t.date)) - 6} ${TOP - 8}h12l-6 9z`} className="fill-honey-500" /></g>
          ))}
          {limits.map((l) => <line key={l.a} x1={x(l.a)} x2={x(l.b)} y1={y(l.value)} y2={y(l.value)} strokeDasharray="7 4" strokeWidth={2} className="stroke-alarm" />)}
          {p && <line x1={x(time(p.date))} x2={x(time(p.date))} y1={TOP} y2={H - BOTTOM} className="stroke-ink-soft" />}
          <path d={path} fill="none" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" className="stroke-leaf" />
          {points.map((pt, i) => <circle key={pt.id} cx={x(time(pt.date))} cy={y(pt.value)} r={i === active ? 6 : 4.5} strokeWidth={2} className="fill-leaf stroke-white" />)}
        </svg>
        {p && (
          <div className="pointer-events-none absolute z-10 w-40 rounded-xl bg-ink px-3 py-2 text-honey-50 shadow-lg" style={{ left: Math.min(width - 160, Math.max(0, x(time(p.date)) - 80)), top: y(p.value) > H / 2 ? Math.max(0, y(p.value) - 72) : y(p.value) + 14 }}>
            <b className="block">{fmtNum(p.value, 1)} pro Tag</b><span className="text-sm">{fmtDate(p.date)}</span>
          </div>
        )}
      </div>
      {(limits.length > 0 || shown.length > 0) && (
        <figcaption className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-ink-soft">
          {limits.length > 0 && <span className="inline-flex items-center gap-2"><svg width="24" height="4" aria-hidden><line x2="24" y1="2" y2="2" strokeWidth="2" strokeDasharray="7 4" className="stroke-alarm" /></svg> Kritischer Richtwert</span>}
          {shown.length > 0 && <span className="inline-flex items-center gap-2"><svg width="12" height="9" aria-hidden><path d="M0 0h12l-6 9z" className="fill-honey-500" /></svg> Behandlung</span>}
        </figcaption>
      )}
    </figure>
  )
}
