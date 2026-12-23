import { LuRefreshCw } from 'react-icons/lu'
import { useNewVersion } from '../lib/update'

/** Streifen unter der Kopfzeile: Geladen wird erst auf Tippen, damit nichts Angefangenes verloren geht */
export function UpdateBar() {
  if (!useNewVersion()) return null
  return (
    <div className="bg-water text-water-ink" role="status">
      <div className="mx-auto flex max-w-5xl items-center gap-2 px-4 md:px-8">
        <LuRefreshCw className="size-5 shrink-0" aria-hidden /> <span className="flex-1 font-bold">Neue Version der App</span>
        <button type="button" onClick={() => window.location.reload()} className="-mr-2 min-h-11 rounded-xl px-2 font-bold underline underline-offset-4 hover:bg-white/40">Jetzt laden</button>
      </div>
    </div>
  )
}
