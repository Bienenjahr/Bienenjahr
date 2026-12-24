import { LuCheck } from 'react-icons/lu'
import type { Colony } from '../lib/types'
import { colonyKind } from './Hive'
import { Button, cx } from './ui'

/** Großer Schalter, auch mit Handschuhen gut zu treffen */
export const Toggle = ({ on, onClick, color = 'bg-ink text-honey-50', children }: { on: boolean; onClick: () => void; color?: string; children: string }) => (
  <button type="button" aria-pressed={on} onClick={onClick}
    className={cx('flex min-h-14 min-w-0 flex-1 items-center justify-center gap-1 rounded-xl px-2 font-bold [overflow-wrap:anywhere]', on ? color : 'bg-honey-100 hover:bg-honey-200')}>
    {on && <LuCheck className="size-5 shrink-0" aria-hidden />}{children}
  </button>
)

/** Volk zum Auswählen in seiner Farbe: hell, solange es frei ist, kräftig mit Haken, sobald es gewählt ist */
function ColonyToggle({ colony, on, onClick }: { colony: Pick<Colony, 'name' | 'is_split' | 'status'>; on: boolean; onClick: () => void }) {
  const kind = colonyKind(colony)
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={cx('relative flex min-h-16 min-w-0 items-center rounded-xl px-3 py-2 text-left ring-2 ring-inset', on ? cx(kind.band, 'ring-ink') : kind.tile)}>
      {on && <LuCheck className="absolute right-2 top-2 size-5" aria-hidden />}
      <span className="min-w-0 [overflow-wrap:anywhere]"><span className="block pr-5 font-bold leading-tight">{colony.name}</span><span className="block text-sm">{kind.label}</span></span>
    </button>
  )
}

/** Auswahl mehrerer Völker mit „Alle“ */
export function PickMany({ title, items, picked, onChange, all: offerAll = true }: { all?: boolean; title: string; items: Pick<Colony, 'id' | 'name' | 'is_split' | 'status'>[]; picked: string[]; onChange: (ids: string[]) => void }) {
  const ids = items.map((c) => c.id), all = ids.every((i) => picked.includes(i))
  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-3">
        <h3 className="min-w-0 font-bold [overflow-wrap:anywhere]">{title}</h3>
        {offerAll && ids.length > 1 && <Button variant="ghost" onClick={() => onChange(all ? picked.filter((p) => !ids.includes(p)) : [...new Set([...picked, ...ids])])}>{all ? 'Keine' : 'Alle'}</Button>}
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {items.map((c) => <ColonyToggle key={c.id} colony={c} on={picked.includes(c.id)} onClick={() => onChange(picked.includes(c.id) ? picked.filter((p) => p !== c.id) : [...picked, c.id])} />)}
      </div>
    </div>
  )
}
