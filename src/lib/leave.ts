import { confirmAction, useAction } from '../components/ui'
import { discard, useSync } from './offline'
import { signOut } from './push'

/** Abmelden mit Rückfrage: Einträge, die noch auf Empfang warten, sollen nicht unbemerkt verloren gehen */
export function useLeave() {
  const { ops } = useSync()
  const { busy, run } = useAction()
  const leave = async () => {
    if (ops.length && !(await confirmAction('Trotzdem abmelden?', `${ops.length === 1 ? 'Ein Eintrag ist' : `${ops.length} Einträge sind`} noch nicht übertragen und ${ops.length === 1 ? 'geht' : 'gehen'} verloren. Warte besser, bis du Empfang hast.`, 'Abmelden'))) return
    await run(async () => { await signOut(); await discard(ops.map((o) => o.id)) })
  }
  return { busy, leave }
}
