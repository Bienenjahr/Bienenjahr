import { LuCheck } from 'react-icons/lu'
import { Button, cx } from './ui'

/** Großer Schalter, auch mit Handschuhen gut zu treffen */
export const Toggle = ({ on, onClick, color = 'bg-ink text-honey-50', children }: { on: boolean; onClick: () => void; color?: string; children: string }) => (
  <button type="button" aria-pressed={on} onClick={onClick}
    className={cx('flex min-h-14 min-w-0 flex-1 items-center justify-center gap-1 rounded-xl px-2 font-bold [overflow-wrap:anywhere]', on ? color : 'bg-honey-100 hover:bg-honey-200')}>
    {on && <LuCheck className="size-5 shrink-0" aria-hidden />}{children}
  </button>
)

/** Auswahl mehrerer Völker mit „Alle“ */
export function PickMany({ title, items, picked, onChange }: { title: string; items: { id: string; name: string }[]; picked: string[]; onChange: (ids: string[]) => void }) {
  const ids = items.map((c) => c.id), all = ids.every((i) => picked.includes(i))
  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-3">
        <h3 className="min-w-0 font-bold [overflow-wrap:anywhere]">{title}</h3>
        {ids.length > 1 && <Button variant="ghost" onClick={() => onChange(all ? picked.filter((p) => !ids.includes(p)) : [...new Set([...picked, ...ids])])}>{all ? 'Keine' : 'Alle'}</Button>}
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {items.map((c) => <Toggle key={c.id} on={picked.includes(c.id)} onClick={() => onChange(picked.includes(c.id) ? picked.filter((p) => p !== c.id) : [...picked, c.id])}>{c.name}</Toggle>)}
      </div>
    </div>
  )
}
