import { useSyncExternalStore } from 'react'
import type { MouseEvent, ReactNode } from 'react'
import { getPath, pushPath, subscribe } from './location'

export const usePath = () => useSyncExternalStore(subscribe, getPath)

export function navigate(path: string, replace = false) {
  pushPath(path, replace)
  window.scrollTo(0, 0)
}

export function Link({ to, className, children, current, label }: { to: string; label?: string; className?: string; children: ReactNode; current?: boolean }) {
  return (
    <a
      href={to}
      className={className}
      aria-label={label}
      aria-current={current ? 'page' : undefined}
      onClick={(e: MouseEvent) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return
        e.preventDefault()
        navigate(to)
      }}
    >
      {children}
    </a>
  )
}
