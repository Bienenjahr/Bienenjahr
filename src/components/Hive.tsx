import type { Colony } from '../lib/types'

/** Internationale Farbregel für Königinnen, nach der letzten Ziffer des Jahres */
const MARKS: [string, string][] = [['Blau', '#2f6fd0'], ['Weiß', '#ffffff'], ['Gelb', '#ffd400'], ['Rot', '#d3312b'], ['Grün', '#3c9a46']]
export const queenMark = (year: number) => MARKS[year % 5]

export function QueenYear({ year }: { year: number | null }) {
  if (!year) return <>unbekannt</>
  const [name, color] = queenMark(year)
  return (
    <span className="inline-flex items-center gap-1.5">
      {year}
      <span role="img" aria-label={`Zeichnungsfarbe ${name}`} title={`Zeichnungsfarbe ${name}`}
        className="size-3.5 rounded-full border-2 border-ink" style={{ background: color }} />
    </span>
  )
}

/** Zeichnet die Beute so, wie sie am Stand steht: unten Zargen, oben Honigräume */
export function Hive({ colony, className }: { colony: Pick<Colony, 'boxes' | 'honey_supers' | 'status'>; className?: string }) {
  const boxes = Math.min(colony.boxes, 6)
  const supers = Math.min(colony.honey_supers, 6)
  const height = 22 + boxes * 22 + supers * 14
  const total = Math.max(height, 94)
  let y = total - 8
  const parts = []
  for (let i = 0; i < boxes; i++) {
    y -= 22
    parts.push(<g key={`b${i}`}><rect x="10" y={y} width="60" height="21" rx="2" fill="#b98d2f" /><rect x="33" y={y + 7} width="14" height="4" rx="2" fill="#192e0f" opacity=".45" /></g>)
  }
  for (let i = 0; i < supers; i++) {
    y -= 14
    parts.push(<g key={`h${i}`}><rect x="10" y={y} width="60" height="13" rx="2" fill="#e6c678" /><rect x="35" y={y + 5} width="10" height="3" rx="1.5" fill="#192e0f" opacity=".45" /></g>)
  }
  return (
    <svg viewBox={`0 0 80 ${total}`} className={className} role="img" opacity={colony.status === 'archived' ? 0.4 : 1}
      aria-label={`Beute mit ${colony.boxes} Zargen und ${colony.honey_supers} Honigräumen`}>
      {parts}
      <rect x="5" y={y - 7} width="70" height="6.500" rx="2" fill="#192e0f" />
      <rect x="6" y={total - 8} width="68" height="5" rx="1.500" fill="#192e0f" />
      <rect x="28" y={total - 12} width="24" height="4" rx="1" fill="#192e0f" />
      <rect x="12" y={total - 3} width="6" height="3" fill="#192e0f" /><rect x="62" y={total - 3} width="6" height="3" fill="#192e0f" />
    </svg>
  )
}

/** Wirtschaftsvölker sind golden, Ableger grün, Archiviertes grau. Der Name steht immer dabei. */
export const colonyKind = (c: Pick<Colony, 'is_split' | 'status'>) => ({
  label: c.is_split ? 'Ableger' : 'Wirtschaftsvolk',
  ...(c.status === 'archived' ? { band: 'bg-stone-500 text-white', tile: 'bg-white ring-stone-300' }
    : c.is_split ? { band: 'bg-leaf text-white', tile: 'bg-split-soft ring-leaf' }
      : { band: 'bg-honey-400 text-ink', tile: 'bg-hive-soft ring-honey-400' }),
})
