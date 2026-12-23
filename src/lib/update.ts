import { useEffect, useState } from 'react'

export const NEW_VERSION = 'neue-version'
const main = /\/assets\/index-[\w-]+\.js/
/** Vergleicht die laufende Fassung mit der Startseite vom Server. Die Prüfsumme im Dateinamen ändert sich mit jeder neuen Fassung. */
export const isNewer = (html: string, running: string | undefined) => { const latest = html.match(main)?.[0]; return Boolean(running && latest && latest !== running) }

let known = false, last = 0
async function look() {
  const running = [...document.scripts].map((s) => s.src.match(main)?.[0]).find(Boolean)
  if (known || !running || !navigator.onLine || Date.now() - last < 5 * 60_000) return
  last = Date.now()
  try {
    const response = await fetch('/', { cache: 'no-store' })
    if (response.ok && isNewer(await response.text(), running)) window.dispatchEvent(new Event(NEW_VERSION))
  } catch { /* ohne Empfang beim nächsten Mal */ }
}
window.addEventListener(NEW_VERSION, () => { known = true })
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') look() })
setInterval(look, 30 * 60_000)
setTimeout(look, 15_000)

/** true, sobald auf dem Server eine neuere Fassung der App liegt */
export function useNewVersion() {
  const [ready, setReady] = useState(known)
  useEffect(() => {
    const on = () => setReady(true)
    window.addEventListener(NEW_VERSION, on)
    return () => window.removeEventListener(NEW_VERSION, on)
  }, [])
  return ready
}
