import { useEffect, useState } from 'react'
import { LuCheck, LuVote } from 'react-icons/lu'
import { useMe } from '../lib/auth'
import { q, useLoad } from '../lib/data'
import { fmtDate } from '../lib/format'
import { cached } from '../lib/offline'
import { pollResult } from '../lib/polls'
import { supabase } from '../lib/supabase'
import type { News, PollResult } from '../lib/types'
import { Badge, Button, cx, toast, useAction } from './ui'

const people = (n: number) => (n === 1 ? 'Ein Mitglied hat' : `${n || 'Noch keine'} Mitglieder haben`)
const CHANGED = 'abstimmung-neu'

/** Abstimmung unter einer Nachricht: erst abstimmen, dann das Ergebnis */
export function Poll({ item }: { item: News }) {
  const state = useLoad(() => cached(`poll/${item.id}`, () => pollResult(item.id)), [item.id, JSON.stringify(item.poll), item.valid_until])
  const poll = item.poll!
  const r = state.data
  return (
    <section className="mt-4 grid gap-3 rounded-2xl bg-honey-50 p-3 ring-1 ring-honey-200" aria-label="Abstimmung">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="flex items-center gap-2 text-lg font-extrabold"><LuVote className="size-6" aria-hidden /> Abstimmung</h4>
        {r && (r.is_open ? poll.ends_on && <Badge>bis {fmtDate(poll.ends_on)}</Badge> : <Badge tone="grey">Beendet</Badge>)}
      </div>
      {r ? <Ballot item={item} r={r} reload={state.reload} />
        : state.loading ? <p className="text-ink-soft">Abstimmung wird geladen …</p>
          : <><p className="text-ink-soft">{state.error ?? 'Diese Abstimmung ist nicht mehr verfügbar.'}</p>{state.error && <Button variant="soft" onClick={state.reload}>Noch einmal versuchen</Button>}</>}
    </section>
  )
}

function Ballot({ item, r, reload }: { item: News; r: PollResult; reload: () => Promise<void> }) {
  const poll = item.poll!
  const [picked, setPicked] = useState<number[]>(r.mine ?? [])
  const [edit, setEdit] = useState(false)
  const { busy, run } = useAction()
  const mine = JSON.stringify(r.mine)
  useEffect(() => { setPicked(r.mine ?? []) }, [mine])
  // Dieselbe Abstimmung kann auf einer Seite zweimal vorkommen
  useEffect(() => { window.addEventListener(CHANGED, reload); return () => window.removeEventListener(CHANGED, reload) }, [reload])

  const send = async (choices: number[]) => {
    const ok = await run(() => q(supabase.rpc('vote_poll', { _news: item.id, _choices: choices })))
    if (!ok) return
    toast(choices.length ? 'Deine Stimme ist gespeichert' : 'Deine Stimme ist zurückgezogen')
    setEdit(false)
    await reload()
    window.dispatchEvent(new Event(CHANGED))
  }
  const toggle = (i: number) => setPicked(poll.multiple ? (picked.includes(i) ? picked.filter((x) => x !== i) : [...picked, i]) : [i])

  if (r.can_vote && (!r.mine || edit)) {
    return (
      <>
        <fieldset className="grid gap-2">
          <legend className="mb-2">{poll.multiple ? 'Du kannst mehrere Antworten wählen.' : 'Wähle eine Antwort.'}</legend>
          {poll.options.map((text, i) => (
            <label key={i} className={cx('flex min-h-12 cursor-pointer items-center gap-3 rounded-xl bg-white px-3 py-2 ring-1', picked.includes(i) ? 'ring-2 ring-honey-500' : 'ring-honey-200')}>
              <input type={poll.multiple ? 'checkbox' : 'radio'} name={`poll-${item.id}`} checked={picked.includes(i)} onChange={() => toggle(i)} className="size-6 shrink-0 accent-honey-500" />
              <span className="min-w-0 font-bold [overflow-wrap:anywhere]">{text}</span>
            </label>
          ))}
        </fieldset>
        <p className="text-sm text-ink-soft">{poll.named ? 'Nicht geheim: Die Admins deines Vereins sehen, wer wie abgestimmt hat.' : 'Geheim: In der App sieht niemand, wie du abgestimmt hast.'}</p>
        <Button full busy={busy} disabled={!picked.length} onClick={() => send(picked)}>{r.mine ? 'Stimme ändern' : 'Abstimmen'}</Button>
        {r.mine && (
          <div className="grid grid-cols-2 gap-2">
            <Button variant="ghost" disabled={busy} onClick={() => { setEdit(false); setPicked(r.mine ?? []) }}>Abbrechen</Button>
            <Button variant="soft" disabled={busy} onClick={() => send([])}>Zurückziehen</Button>
          </div>
        )}
        <Counts r={r} />
        {!r.mine && r.counts && <Bars options={poll.options} r={r} />}
        {poll.named && r.voters > 0 && <Voters item={item} r={r} />}
      </>
    )
  }
  return (
    <>
      <Bars options={poll.options} r={r} />
      <Counts r={r} />
      {r.can_vote && <Button variant="soft" onClick={() => setEdit(true)}>Stimme ändern</Button>}
      {poll.named && r.voters > 0 && <Voters item={item} r={r} />}
    </>
  )
}

const Counts = ({ r }: { r: PollResult }) => (
  <p className="text-ink-soft">{r.members === null ? people(r.voters) : `${r.voters} von ${r.members} Mitgliedern haben`} abgestimmt.</p>
)

function Bars({ options, r }: { options: string[]; r: PollResult }) {
  return (
    <>
      <ul className="grid gap-3">
        {options.map((text, i) => {
          const own = r.mine?.includes(i), n = r.counts?.[i] ?? 0, share = r.voters ? Math.round((n / r.voters) * 100) : 0
          return (
            <li key={i}>
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 font-bold [overflow-wrap:anywhere]">{own && <LuCheck className="mr-1 inline size-5" aria-label="Deine Antwort:" />}{text}</span>
                {r.counts && <span className="shrink-0"><b>{n}</b> <span className="text-ink-soft">({share} %)</span></span>}
              </div>
              {r.counts && <div className="mt-1 h-3 overflow-hidden rounded-full bg-honey-200" aria-hidden><div className="h-full rounded-full bg-honey-500" style={{ width: `${share}%` }} /></div>}
            </li>
          )
        })}
      </ul>
      {!r.counts && r.waiting && <p className="text-ink-soft">Das Ergebnis erscheint ab drei Stimmen, damit es geheim bleibt.</p>}
    </>
  )
}

/** Namen je Antwort, nur für Admins und nur, wenn es vor dem Abstimmen angekündigt war */
function Voters({ item, r }: { item: News; r: PollResult }) {
  const { club, clubAdmin } = useMe()
  const [open, setOpen] = useState(false)
  if (!clubAdmin || (item.club_id && item.club_id !== club?.id)) return null
  return (
    <>
      <Button variant="ghost" onClick={() => setOpen(!open)}>{open ? 'Namen ausblenden' : 'Wer hat wie abgestimmt?'}</Button>
      {open && <VoterList item={item} voters={r.voters} />}
    </>
  )
}

function VoterList({ item, voters }: { item: News; voters: number }) {
  const state = useLoad(() => q<{ choice: number; full_name: string }[]>(supabase.rpc('poll_voters', { _news: item.id })), [item.id, voters])
  if (!state.data) return <p className="text-ink-soft">{state.error ?? 'Namen werden geladen …'}</p>
  return (
    <dl className="grid gap-3">
      {item.poll!.options.map((text, i) => (
        <div key={i}>
          <dt className="font-bold [overflow-wrap:anywhere]">{text}</dt>
          <dd className="text-ink-soft [overflow-wrap:anywhere]">{state.data!.filter((v) => v.choice === i).map((v) => v.full_name).join(', ') || 'Niemand'}</dd>
        </div>
      ))}
    </dl>
  )
}
