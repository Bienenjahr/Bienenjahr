import { toast } from '../components/ui'
import { callFunction } from './data'

/** Speichern ist schon passiert: Ein Fehler hier darf nur einen Hinweis auslösen. */
export async function notifyMembers(type: 'news' | 'event' | 'feed_order', id: string, saved: string) {
  try {
    const { sent } = await callFunction('notify', { type, id })
    toast(sent === 0 ? `${saved}. Niemand hat dafür Benachrichtigungen eingeschaltet.` : `${saved}. ${sent === 1 ? 'Ein Mitglied' : `${sent} Mitglieder`} benachrichtigt.`)
  } catch {
    toast(`${saved}, aber die Mitglieder konnten nicht benachrichtigt werden.`, 'error')
  }
}
