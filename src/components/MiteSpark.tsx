import { fmtDate, fmtNum } from '../lib/format'
import { judge, limitFor } from '../lib/varroa'
import type { Colony } from '../lib/types'
import type { MitePoint } from '../lib/varroa'
import { Badge } from './ui'

const W = 260, H = 48, PAD = 6
const time = (iso: string) => Date.parse(`${iso}T00:00:00Z`)

/** Kleine Varroa-Kurve der letzten 12 Monate für die Karte eines Volkes */
export function MiteSpark({ points, colony }: { points: MitePoint[]; colony: Colony }) {
  const last = points[points.length - 1]
  if (!last) return <p className="text-[0.95rem] text-ink-soft">Varroa: noch nicht gezählt</p>
  const verdict = judge(last, colony)
  const end = Date.now(), start = end - 365 * 864e5
  const x = (p: MitePoint) => PAD + ((Math.min(end, Math.max(start, time(p.date))) - start) / (end - start)) * (W - 2 * PAD)
  const top = Math.max(1, ...points.map((p) => p.value)) * 1.05
  const y = (v: number) => H - PAD - (v / top) * (H - 2 * PAD)
  // Der kritische Richtwert erscheint nur, wenn ein Messwert in seine Nähe kam.
  const critical = points.reduce((n, p) => { const l = limitFor(colony, p.date)?.[1] ?? 0; return l >= 5 && p.value >= l / 2 ? l : n }, 0)
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className="text-[0.95rem]"><span className="text-ink-soft">Varroa</span> <b>{fmtNum(last.value, 1)} pro Tag</b> <span className="text-sm text-ink-soft">am {fmtDate(last.date)}</span></p>
        {verdict && verdict.tone !== 'green' && <Badge tone={verdict.tone === 'red' ? 'alarm' : 'hive'}>{verdict.label}</Badge>}
      </div>
      {points.length > 1 && (
        <svg viewBox={`0 0 ${W} ${H}`} className="mt-1 block w-full" role="img" aria-label={`Varroa-Verlauf der letzten 12 Monate, höchster Wert ${fmtNum(Math.max(...points.map((p) => p.value)), 1)} pro Tag`}>
          <line x1={PAD} x2={W - PAD} y1={H - PAD} y2={H - PAD} className="stroke-honey-200" />
          {critical > 0 && top >= critical && <line x1={PAD} x2={W - PAD} y1={y(critical)} y2={y(critical)} strokeDasharray="5 4" className="stroke-alarm" />}
          <path d={points.map((p, i) => `${i ? 'L' : 'M'}${x(p).toFixed(1)} ${y(p.value).toFixed(1)}`).join('')} fill="none" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" className="stroke-leaf" />
          <circle cx={x(last)} cy={y(last.value)} r={4} strokeWidth={2} className="fill-leaf stroke-white" />
        </svg>
      )}
    </div>
  )
}
