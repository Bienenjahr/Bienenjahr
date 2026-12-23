import { useState } from 'react'
import type { ReactNode } from 'react'
import { LuCheck, LuChevronDown, LuLayoutGrid, LuList } from 'react-icons/lu'
import { colonyView, saveView } from '../lib/colonies'
import type { ColonyView } from '../lib/colonies'
import { usePopover } from '../lib/popover'
import { cx } from './ui'

/** Gewählte Ansicht der Völker; sie bleibt auf diesem Gerät gespeichert */
export function useColonyView() {
  const [view, setView] = useState(colonyView)
  return [view, (change: Partial<ColonyView>) => { const next = { ...view, ...change }; saveView(next); setView(next) }] as const
}

/** Aufklappmenü über der Völkerliste: Liste oder Kacheln, Ableger oder Wirtschaftsvölker zuerst */
export function ViewMenu({ view, onChange }: { view: ColonyView; onChange: (change: Partial<ColonyView>) => void }) {
  const { open, setOpen, box, button } = usePopover()
  const pick = (change: Partial<ColonyView>) => { onChange(change); setOpen(false); button.current?.focus() }
  return (
    <div ref={box} className="relative shrink-0">
      <button ref={button} type="button" aria-expanded={open} onClick={() => setOpen(!open)}
        className="flex min-h-12 items-center gap-2 rounded-xl bg-honey-100 px-3 font-bold hover:bg-honey-200">
        {view.compact ? <LuList className="size-5" aria-hidden /> : <LuLayoutGrid className="size-5" aria-hidden />} Ansicht
        <LuChevronDown className={cx('size-5 transition-transform motion-reduce:transition-none', open && 'rotate-180')} aria-hidden />
      </button>
      {open && (
        <div ref={reveal} className="absolute right-0 top-full z-20 mt-1 scroll-mb-28 md:scroll-mb-4 w-72 rounded-2xl bg-white p-2 shadow-xl ring-1 ring-honey-200">
          <Group title="Ansicht">
            <Option on={view.compact} onClick={() => pick({ compact: true })}><LuList className="size-5 shrink-0" aria-hidden /> Liste</Option>
            <Option on={!view.compact} onClick={() => pick({ compact: false })}><LuLayoutGrid className="size-5 shrink-0" aria-hidden /> Kacheln</Option>
          </Group>
          <Group title="Reihenfolge">
            <Option on={view.splitsFirst} onClick={() => pick({ splitsFirst: true })}><Dot color="bg-leaf" /> Ableger zuerst</Option>
            <Option on={!view.splitsFirst} onClick={() => pick({ splitsFirst: false })}><Dot color="bg-honey-400" /> Wirtschaftsvölker zuerst</Option>
          </Group>
        </div>
      )}
    </div>
  )
}

/** Rutscht das Menü ganz ins Bild, damit die Leiste unten nichts verdeckt */
const reveal = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'nearest' })
const Dot = ({ color }: { color: string }) => <span className="flex size-5 shrink-0 items-center justify-center" aria-hidden><span className={cx('size-3.5 rounded-full', color)} /></span>
const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <div role="group" aria-label={title} className="not-first:mt-1 not-first:border-t not-first:border-honey-200 not-first:pt-1">
    <p className="px-3 pb-1 pt-2 text-sm font-bold text-ink-soft">{title}</p>
    {children}
  </div>
)
const Option = ({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) => (
  <button type="button" aria-pressed={on} onClick={onClick} className={cx('flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left font-bold hover:bg-honey-100', on && 'bg-honey-100')}>
    {children}{on && <LuCheck className="ml-auto size-5 shrink-0" aria-hidden />}
  </button>
)
