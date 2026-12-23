import { useState } from 'react'
import { LuCloudOff, LuCloudUpload } from 'react-icons/lu'
import { fmtDateTime } from '../lib/format'
import { discard, retry, useSync } from '../lib/offline'
import { Button, confirmAction, ErrorBox, Modal } from './ui'

/** Zeigt fehlenden Empfang und wartende Einträge an */
export function SyncBar() {
  const { offline, ops, syncing } = useSync()
  const [open, setOpen] = useState(false)
  const entries = ops.filter((o) => o.kind !== 'photo')
  const photos = ops.length - entries.length
  const failed = ops.filter((o) => o.error).length
  if (!offline && !ops.length) return null
  const count = entries.length || photos
  const waiting = !count ? '' : entries.length ? (count === 1 ? 'Ein Eintrag wartet' : `${count} Einträge warten`) : count === 1 ? 'Ein Foto wartet' : `${count} Fotos warten`
  const Icon = offline ? LuCloudOff : LuCloudUpload
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={failed ? 'block w-full bg-alarm-soft text-alarm' : 'block w-full bg-honey-200'}>
        <span className="mx-auto flex min-h-12 max-w-5xl items-center gap-3 px-4 text-left font-bold md:px-8">
          <Icon className="size-5 shrink-0" aria-hidden />
          <span role="status">{failed ? 'Ein Eintrag konnte nicht übertragen werden' : [offline && 'Kein Empfang', waiting || (offline && 'du siehst gespeicherte Daten')].filter(Boolean).join(', ')}</span>
        </span>
      </button>
      {open && (
        <Modal title="Übertragung" onClose={() => setOpen(false)}>
          <div className="grid gap-4">
            <p>{offline ? 'Gerade gibt es keinen Empfang. Neue Durchsichten, Ernten und Erinnerungen speichert die App auf diesem Gerät und überträgt sie später von selbst.' : 'Diese Einträge liegen noch auf diesem Gerät.'}</p>
            {ops.length > 0 && (
              <ul className="grid gap-2">
                {ops.map((o) => (
                  <li key={o.id} className="grid gap-2 rounded-xl bg-white p-3 ring-1 ring-honey-200">
                    <span><b className="[overflow-wrap:anywhere]">{o.label}</b><br /><span className="text-sm text-ink-soft">{fmtDateTime(o.at)}</span></span>
                    {o.error && <ErrorBox text={o.error} />}
                    {o.error && <Button variant="ghost" onClick={async () => { if (await confirmAction('Eintrag verwerfen?', `„${o.label}“ wird nicht übertragen und geht verloren.`, 'Verwerfen')) discard([o.id]) }}>Verwerfen</Button>}
                  </li>
                ))}
              </ul>
            )}
            <Button full busy={syncing} onClick={retry}>Jetzt versuchen</Button>
          </div>
        </Modal>
      )}
    </>
  )
}
