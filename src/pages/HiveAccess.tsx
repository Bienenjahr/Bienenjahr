import { createContext, useContext } from 'react'

/** Wer an fremden Völkern mitarbeitet, darf eintragen, aber nur die eigenen Einträge ändern. Verbindlich prüft das die Datenbank. */
export interface HiveAccess { add: boolean; mayEdit: (by?: string | null) => boolean; author: (by?: string | null) => string | null }
export const Access = createContext<HiveAccess>({ add: false, mayEdit: () => false, author: () => null })

/** Nennt, wer eingetragen hat, sofern es nicht der Besitzer war */
export function Author({ by }: { by?: string | null }) {
  const name = useContext(Access).author(by)
  return name ? <p className="text-sm text-ink-soft [overflow-wrap:anywhere]">Eingetragen von {name}</p> : null
}
