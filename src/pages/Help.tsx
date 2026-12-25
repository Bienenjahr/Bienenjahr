import { useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import { LuAward, LuPencil, LuPlus, LuThumbsUp, LuTrash2 } from 'react-icons/lu'
import { useMe } from '../lib/auth'
import { adminTags, authorNames, callFunction, q, useLoad } from '../lib/data'
import { fmtDate, orNull } from '../lib/format'
import { Link, navigate } from '../lib/router'
import { supabase } from '../lib/supabase'
import { QUESTION_CATEGORIES, SUGGESTION_STATUS } from '../lib/types'
import type { Answer, Question, Suggestion } from '../lib/types'
import { AdminTag, Badge, Button, Card, confirmAction, cx, Empty, FormModal, Loaded, SearchField, Select, Tabs, TextArea, TextField, toast, useAction, useForm } from '../components/ui'
import { Page } from '../components/Layout'
import { Ads } from './Ads'
import { Glossary } from './Glossary'
import { Recommend } from './Recommend'

type Tab = 'fragen' | 'glossar' | 'anzeigen' | 'ideen' | 'empfehlen'
let lastTab: Tab = 'fragen'

/** Bereich „Info“. Die Adressen beginnen weiter mit /hilfe, damit ältere Mitteilungen ihr Ziel finden. */
export function Info({ start }: { start?: Tab }) {
  if (start) lastTab = start
  const [tab, setTab] = useState<Tab>(lastTab)
  return (
    <Page title="Info">
      <Tabs label="Bereich" tabs={{ fragen: 'Fragen', glossar: 'Glossar', anzeigen: 'Kleinanzeigen', ideen: 'App verbessern', empfehlen: 'App empfehlen' }} value={tab} onChange={(t) => { lastTab = t; setTab(t); if (start) navigate('/hilfe', true) }} />
      {tab === 'fragen' ? <Questions /> : tab === 'glossar' ? <Glossary /> : tab === 'anzeigen' ? <Ads /> : tab === 'empfehlen' ? <Recommend /> : <Suggestions />}
    </Page>
  )
}

// ------------------------------------------------------------ Fragen und Antworten
function Questions() {
  const [category, setCategory] = useState('')
  const [search, setSearch] = useState('')
  const [asking, setAsking] = useState(false)
  const state = useLoad(async () => {
    const questions = await q<(Question & { answer_count: number })[]>(supabase.from('question_overview').select('*').order('created_at', { ascending: false }).limit(500))
    const ids = questions.map((x) => x.author_id)
    const [nameOf, tagOf] = await Promise.all([authorNames(ids), adminTags(ids)])
    return { questions, nameOf, tagOf }
  }, [])
  return (
    <>
      <Button full onClick={() => setAsking(true)}><LuPlus className="size-5" /> Frage stellen</Button>
      <SearchField label="Fragen durchsuchen" value={search} onChange={setSearch} />
      <Select label="Kategorie" options={QUESTION_CATEGORIES} empty="Alle Kategorien" value={category} onChange={setCategory} />
      <Loaded state={state} text="Fragen werden geladen …">
        {({ questions, nameOf, tagOf }) => {
          const term = search.trim().toLowerCase()
          const list = questions.filter((x) => (!category || x.category === category) && `${x.title} ${x.body}`.toLowerCase().includes(term))
          if (!list.length) {
            return questions.length ? <Empty title="Nichts gefunden" text="Versuche ein anderes Stichwort oder stelle die Frage selbst." />
              : <Empty title="Noch keine Fragen" text="Stell die erste. Andere Imkerinnen und Imker helfen dir weiter." />
          }
          return (
            <div className="grid gap-3">
              {list.map((x) => (
                <Link key={x.id} to={`/hilfe/frage/${x.id}`} className="block min-w-0 rounded-2xl bg-white p-4 ring-1 ring-honey-200 hover:ring-2 hover:ring-honey-500">
                  <div className="flex flex-wrap gap-1.5">
                    <Badge>{x.category}</Badge>
                    {x.best_answer_id && <Badge tone="green">Gelöst</Badge>}
                    <Badge tone="grey">{x.answer_count === 1 ? 'Eine Antwort' : `${x.answer_count || 'Keine'} Antworten`}</Badge>
                  </div>
                  <h3 className="mt-2 text-lg font-extrabold [overflow-wrap:anywhere]">{x.title}</h3>
                  <p className="text-sm text-ink-soft">{nameOf(x.author_id)}<AdminTag className="ml-1.5" role={tagOf(x.author_id)} />, {fmtDate(x.created_at)}</p>
                </Link>
              ))}
            </div>
          )
        }}
      </Loaded>
      {asking && <QuestionForm onClose={() => setAsking(false)} onSaved={(id) => navigate(`/hilfe/frage/${id}`)} />}
    </>
  )
}

function QuestionForm({ item, onClose, onSaved }: { item?: Question; onClose: () => void; onSaved: (id: string) => void }) {
  const { f, set } = useForm({ category: item?.category ?? '', title: item?.title ?? '', body: item?.body ?? '' })
  const save = async () => {
    const row = { category: f.category, title: f.title.trim(), body: f.body.trim() }
    const saved = await q<Question>(item
      ? supabase.from('questions').update(row).eq('id', item.id).select().single()
      : supabase.from('questions').insert(row).select().single())
    toast(item ? 'Frage gespeichert' : 'Frage veröffentlicht')
    // Benachrichtigt alle, die das eingestellt haben. Ein Fehler dabei ist für die fragende Person unwichtig.
    if (!item) callFunction('notify', { type: 'question', id: saved.id }).catch(() => undefined)
    onSaved(saved.id)
  }
  return (
    <FormModal title={item ? 'Frage bearbeiten' : 'Frage stellen'} submit={item ? 'Speichern' : 'Veröffentlichen'} onSave={save} onClose={onClose}>
      <Select label="Kategorie" required options={QUESTION_CATEGORIES} empty="Bitte wählen" value={f.category} onChange={set('category')} />
      <TextField label="Kurze Frage" required value={f.title} onChange={set('title')} />
      <TextArea label="Beschreibung" required rows={6} maxLength={10000} hint="Je genauer du beschreibst, desto besser werden die Antworten." value={f.body} onChange={set('body')} />
    </FormModal>
  )
}

export function QuestionDetail({ id }: { id: string }) {
  const { me, isGlobal } = useMe()
  const [editing, setEditing] = useState(false)
  const [editAnswer, setEditAnswer] = useState<Answer | null>(null)
  const [text, setText] = useState('')
  const { busy, run } = useAction()
  const state = useLoad(async () => {
    const [question, answers] = await Promise.all([
      q<Question>(supabase.from('questions').select('*').eq('id', id).single()),
      q<Answer[]>(supabase.from('answers').select('*').eq('question_id', id).order('created_at')),
    ])
    const ids = [question.author_id, ...answers.map((a) => a.author_id)]
    const [nameOf, tagOf] = await Promise.all([authorNames(ids), adminTags(ids)])
    return { question, answers, nameOf, tagOf }
  }, [id])

  const reply = (e: FormEvent) => {
    e.preventDefault()
    run(async () => {
      const answer = await q<Answer>(supabase.from('answers').insert({ question_id: id, body: text.trim() }).select().single())
      setText('')
      toast('Antwort veröffentlicht')
      state.reload()
      // Benachrichtigt die fragende Person, falls sie das eingestellt hat. Ein Fehler dabei ist für die antwortende Person unwichtig.
      callFunction('notify', { type: 'answer', id: answer.id }).catch(() => undefined)
    })
  }
  const markBest = (answerId: string | null) => run(async () => {
    await q(supabase.from('questions').update({ best_answer_id: answerId }).eq('id', id).select().single())
    toast(answerId ? 'Als beste Antwort markiert' : 'Markierung entfernt')
    await state.reload()
  })
  const removeAnswer = async (a: Answer) => {
    if (!(await confirmAction('Antwort löschen?', 'Die Antwort verschwindet für alle.'))) return
    if (await run(() => q(supabase.from('answers').delete().eq('id', a.id)))) { toast('Antwort gelöscht'); state.reload() }
  }
  const removeQuestion = async () => {
    if (!(await confirmAction('Frage löschen?', 'Auch alle Antworten werden gelöscht.'))) return
    if (await run(() => q(supabase.from('questions').delete().eq('id', id)))) { toast('Frage gelöscht'); navigate('/hilfe', true) }
  }
  return (
    <Page title={state.data?.question.title ?? 'Frage'} back={{ to: '/hilfe', label: 'Info' }}>
      <Loaded state={state} text="Frage wird geladen …">
        {({ question, answers, nameOf, tagOf }) => {
          const mine = question.author_id === me.id
          const sorted = [...answers].sort((a, b) => Number(b.id === question.best_answer_id) - Number(a.id === question.best_answer_id))
          return (
            <>
              <Card>
                <div className="flex flex-wrap items-center gap-2"><Badge>{question.category}</Badge><span className="text-sm text-ink-soft">{nameOf(question.author_id)}<AdminTag className="ml-1.5" role={tagOf(question.author_id)} />, {fmtDate(question.created_at)}</span></div>
                <p className="mt-3 max-w-prose whitespace-pre-line [overflow-wrap:anywhere]">{question.body}</p>
                {(mine || isGlobal) && (
                  <div className="mt-2 flex gap-2">
                    {mine && <Button variant="ghost" onClick={() => setEditing(true)}><LuPencil className="size-5" /> Bearbeiten</Button>}
                    <Button variant="ghost" onClick={removeQuestion}><LuTrash2 className="size-5" /> Löschen</Button>
                  </div>
                )}
              </Card>
              <h2 className="text-2xl font-extrabold">{answers.length === 1 ? 'Eine Antwort' : `${answers.length || 'Keine'} Antworten`}</h2>
              {sorted.map((a) => {
                const best = a.id === question.best_answer_id
                return (
                  <Card key={a.id} className={cx(best && 'bg-leaf-soft! ring-2! ring-leaf!')}>
                    {best && <p className="mb-2 flex items-center gap-2 font-extrabold text-leaf"><LuAward className="size-5" /> Beste Antwort</p>}
                    <p className="max-w-prose whitespace-pre-line [overflow-wrap:anywhere]">{a.body}</p>
                    <p className="mt-2 text-sm text-ink-soft">{nameOf(a.author_id)}<AdminTag className="ml-1.5" role={tagOf(a.author_id)} />, {fmtDate(a.created_at)}</p>
                    <div className="flex flex-wrap gap-2">
                      {mine && <Button variant={best ? 'ghost' : 'soft'} className="mt-2" disabled={busy} onClick={() => markBest(best ? null : a.id)}><LuAward className="size-5" /> {best ? 'Markierung entfernen' : 'Beste Antwort'}</Button>}
                      {a.author_id === me.id && <Button variant="ghost" className="mt-2" onClick={() => setEditAnswer(a)}><LuPencil className="size-5" /> Bearbeiten</Button>}
                      {(a.author_id === me.id || isGlobal) && <Button variant="ghost" className="mt-2" onClick={() => removeAnswer(a)}><LuTrash2 className="size-5" /> Löschen</Button>}
                    </div>
                  </Card>
                )
              })}
              {!answers.length && <p className="text-ink-soft">Weißt du etwas dazu? Schreib die erste Antwort.</p>}
              <Card>
                <form className="grid gap-3" onSubmit={reply}>
                  <TextArea label="Deine Antwort" required rows={4} maxLength={10000} value={text} onChange={setText} />
                  <div><Button type="submit" busy={busy} disabled={!text.trim()}>Antworten</Button></div>
                </form>
              </Card>
              {editing && <QuestionForm item={question} onClose={() => setEditing(false)} onSaved={state.reload} />}
              {editAnswer && <AnswerForm answer={editAnswer} onClose={() => setEditAnswer(null)} onSaved={state.reload} />}
            </>
          )
        }}
      </Loaded>
    </Page>
  )
}

function AnswerForm({ answer, onClose, onSaved }: { answer: Answer; onClose: () => void; onSaved: () => void }) {
  const [text, setText] = useState(answer.body)
  return (
    <FormModal title="Antwort bearbeiten" onClose={onClose} onSave={async () => {
      await q(supabase.from('answers').update({ body: text.trim() }).eq('id', answer.id).select().single())
      toast('Antwort gespeichert')
      onSaved()
    }}>
      <TextArea label="Antwort" required rows={6} maxLength={10000} value={text} onChange={setText} />
    </FormModal>
  )
}

// ------------------------------------------------------------ Verbesserungsvorschläge
const STATUS_TONE: Record<string, 'honey' | 'green' | 'grey'> = { new: 'honey', planned: 'honey', implemented: 'green', rejected: 'grey' }

function Suggestions() {
  const { me, isGlobal } = useMe()
  const [sort, setSort] = useState<'votes' | 'new'>('votes')
  const [adding, setAdding] = useState(false)
  const { busy, run } = useAction()
  const state = useLoad(async () => {
    const list = await q<Suggestion[]>(supabase.from('suggestions').select('*').order('created_at', { ascending: false }).limit(500))
    const [votes, nameOf, tagOf] = await Promise.all([
      q<{ suggestion_id: string }[]>(supabase.from('suggestion_votes').select('suggestion_id').eq('user_id', me.id)),
      authorNames(list.map((s) => s.author_id)),
      adminTags(list.map((s) => s.author_id)),
    ])
    return { list, nameOf, tagOf, voted: new Set(votes.map((v) => v.suggestion_id)) }
  }, [me.id])
  const vote = (s: Suggestion, voted: boolean) => run(async () => {
    await q(voted
      ? supabase.from('suggestion_votes').delete().eq('suggestion_id', s.id).eq('user_id', me.id)
      : supabase.from('suggestion_votes').insert({ suggestion_id: s.id }))
    await state.reload()
  })
  const setStatus = (s: Suggestion, status: string) => run(async () => {
    await q(supabase.from('suggestions').update({ status }).eq('id', s.id).select().single())
    toast('Status gespeichert')
    await state.reload()
  })
  const remove = async (s: Suggestion) => {
    if (!(await confirmAction('Vorschlag löschen?', `„${s.title}“ und alle Stimmen werden entfernt.`))) return
    if (await run(() => q(supabase.from('suggestions').delete().eq('id', s.id)))) { toast('Vorschlag gelöscht'); state.reload() }
  }
  return (
    <>
      <Button full onClick={() => setAdding(true)}><LuPlus className="size-5" /> Vorschlag einreichen</Button>
      <Tabs label="Sortierung" tabs={{ votes: 'Meiste Stimmen', new: 'Neueste' }} value={sort} onChange={setSort} />
      <Loaded state={state} text="Vorschläge werden geladen …">
        {({ list, nameOf, tagOf, voted }) => list.length ? (
          <ul className="grid gap-3">
            {[...list].sort((a, b) => (sort === 'votes' ? b.vote_count - a.vote_count : 0)).map((s) => {
              const on = voted.has(s.id)
              return (
                <li key={s.id}>
                  <Card className="flex items-start gap-4">
                    <button type="button" aria-pressed={on} disabled={busy} onClick={() => vote(s, on)}
                      aria-label={`${s.vote_count} Stimmen. ${on ? 'Stimme zurücknehmen' : 'Dafür stimmen'}`}
                      className={cx('flex min-h-16 w-14 shrink-0 flex-col items-center justify-center rounded-xl text-lg font-black', on ? 'bg-ink text-honey-50' : 'bg-honey-100 hover:bg-honey-200')}>
                      <LuThumbsUp className="size-5" />{s.vote_count}
                    </button>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-lg font-extrabold [overflow-wrap:anywhere]">{s.title}</h3>
                      {s.body && <p className="whitespace-pre-line [overflow-wrap:anywhere]">{s.body}</p>}
                      <p className="mt-1 text-sm text-ink-soft">{nameOf(s.author_id)}<AdminTag className="ml-1.5" role={tagOf(s.author_id)} />, {fmtDate(s.created_at)}</p>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        {isGlobal ? (
                          <select aria-label={`Status von ${s.title}`} value={s.status} disabled={busy} onChange={(e: ChangeEvent<HTMLSelectElement>) => setStatus(s, e.target.value)}
                            className="min-h-12 rounded-xl border-2 border-honey-200 bg-white px-2 text-base font-bold">
                            {Object.entries(SUGGESTION_STATUS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                          </select>
                        ) : <Badge tone={STATUS_TONE[s.status]}>{SUGGESTION_STATUS[s.status]}</Badge>}
                        {(isGlobal || s.author_id === me.id) && <Button variant="ghost" className="px-0!" label="Vorschlag löschen" onClick={() => remove(s)}><LuTrash2 className="size-5" /></Button>}
                      </div>
                    </div>
                  </Card>
                </li>
              )
            })}
          </ul>
        ) : <Empty title="Noch keine Vorschläge" text="Was würde dir die Arbeit mit der App erleichtern? Reiche die erste Idee ein." />}
      </Loaded>
      {adding && <SuggestionForm onClose={() => setAdding(false)} onSaved={state.reload} />}
    </>
  )
}

function SuggestionForm({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { f, set } = useForm({ title: '', body: '' })
  return (
    <FormModal title="Vorschlag einreichen" submit="Einreichen" onClose={onClose} onSave={async () => {
      await q(supabase.from('suggestions').insert({ title: f.title.trim(), body: orNull(f.body) }))
      toast('Vorschlag eingereicht')
      onSaved()
    }}>
      <TextField label="Deine Idee" required value={f.title} onChange={set('title')} />
      <TextArea label="Beschreibung" rows={4} value={f.body} onChange={set('body')} />
    </FormModal>
  )
}
