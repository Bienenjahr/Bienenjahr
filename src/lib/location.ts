// Dünne Schicht über der Browser-Adresse, damit die App ohne Router-Bibliothek auskommt.
const listeners = new Set<() => void>()
export const getPath = () => window.location.pathname
export function pushPath(path: string, replace = false) {
  if (path === getPath()) return
  if (replace) window.history.replaceState(null, '', path)
  else window.history.pushState(null, '', path)
  listeners.forEach((l) => l())
}
export function subscribe(listener: () => void) {
  listeners.add(listener)
  window.addEventListener('popstate', listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('popstate', listener)
  }
}
