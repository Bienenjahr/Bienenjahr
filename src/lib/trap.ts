import { isoDay } from './format'

export interface BroodTrap { id: string; colony_id: string; started_on: string; combs: number; done_steps: number[]; created_by?: string | null }
export interface TrapStep { step: number; day: number; date: string; title: string; todo: string[] }

const plus = (iso: string, n: number) => { const [y, m, d] = iso.split('-').map(Number); return isoDay(new Date(y, m - 1, d + n)) }

/**
 * Ablauf nach der Anleitung der LWG Bayern: Die Königin sitzt je 9 Tage auf einer Bannwabe. Danach bleibt die Wabe weitere 9 Tage im Volk,
 * bis sie verdeckelt ist, und wird mit den Milben entnommen. Die Kurztexte der Erinnerungen stehen in der Datenbank (private.trap_title).
 */
export function trapSteps(start: string, combs: number): TrapStep[] {
  const melt = (n: number) => `Wabe ${n} ist verdeckelt: Bienen abfegen, Wabe entnehmen und einschmelzen oder einfrieren.`
  return Array.from({ length: combs + 2 }, (_, step) => {
    const base = { step, day: step * 9, date: plus(start, step * 9) }
    if (step === 0) return { ...base, title: 'Königin einsperren', todo: ['Königin suchen und auf Wabe 1 in die Wabentasche setzen.', 'Prüfen, ob die Tasche dicht ist, und sie mitten ins Brutnest hängen.'] }
    if (step < combs) return { ...base, title: `Königin auf Wabe ${step + 1}`, todo: [`Königin auf Wabe ${step + 1} umsetzen und die Tasche zurückhängen.`, `Wabe ${step} direkt neben die Tasche hängen und auf Weiselzellen achten.`, ...(step > 1 ? [melt(step - 1)] : [])] }
    if (step === combs) return { ...base, title: 'Königin freilassen', todo: ['Königin aus der Tasche ins Volk laufen lassen.', `Wabe ${combs} bleibt noch 9 Tage im Volk.`, melt(combs - 1)] }
    return { ...base, title: 'Letzte Wabe entnehmen', todo: [melt(combs), 'Danach den Milbenfall zählen, um den Erfolg zu prüfen.'] }
  })
}
export const trapFinished = (t: BroodTrap) => t.done_steps.includes(t.combs + 1)
