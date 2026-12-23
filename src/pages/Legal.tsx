import { useState } from 'react'
import type { ChangeEvent } from 'react'
import { LuPencil } from 'react-icons/lu'
import { useLoad, q } from '../lib/data'
import { fmtDate } from '../lib/format'
import { LEGAL, loadLegal, openBlanks, TEMPLATES } from '../lib/legal'
import type { LegalKey, LegalPage } from '../lib/legal'
import { Link } from '../lib/router'
import { supabase } from '../lib/supabase'
import { Badge, Button, Card, confirmAction, FormModal, Loaded, Modal, TextArea, toast } from '../components/ui'
import { Page } from '../components/Layout'

function LegalText({ page }: { page: LegalKey }) {
  const state = useLoad(() => loadLegal(page), [page])
  return (
    <Loaded state={state}>
      {(p) => p.body.trim() ? (
        <div className="grid max-w-prose gap-1 [overflow-wrap:anywhere]">
          {p.body.split('\n').map((line, i) => line.startsWith('# ')
            ? <h2 key={i} className="mt-4 text-xl font-extrabold first:mt-0">{line.slice(2)}</h2>
            : line.trim() && <p key={i}>{line}</p>)}
          <p className="mt-4 text-sm text-ink-soft">Stand {fmtDate(p.updated_at)}</p>
        </div>
      ) : <p className="text-ink-soft">Dieser Text wird gerade vorbereitet.</p>}
    </Loaded>
  )
}

/** Öffentliche Seite, auch ohne Anmeldung erreichbar */
export function LegalView({ page, signedIn }: { page: LegalKey; signedIn: boolean }) {
  return (
    <Page title={LEGAL[page]} back={signedIn ? { to: '/profil/einstellungen', label: 'Einstellungen' } : { to: '/anmelden', label: 'Zur Anmeldung' }}>
      <Card><LegalText page={page} /></Card>
    </Page>
  )
}

export function LegalLinks({ className = '' }: { className?: string }) {
  const link = 'inline-flex min-h-12 items-center underline decoration-honey-500 underline-offset-4'
  return (
    <p className={`flex flex-wrap gap-x-6 ${className}`}>
      <Link to="/impressum" className={link}>Impressum</Link>
      <Link to="/datenschutz" className={link}>Datenschutz</Link>
    </p>
  )
}

/** Pflichthaken vor dem Anlegen eines Kontos. Öffnet den Text im Dialog, damit Eingaben erhalten bleiben. */
export function PrivacyConsent({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="flex items-start gap-3 rounded-xl bg-honey-100 p-3">
      <input id="datenschutz" type="checkbox" required checked={checked} onChange={(e: ChangeEvent<HTMLInputElement>) => onChange(e.target.checked)} className="mt-0.5 size-6 shrink-0 accent-honey-500" />
      <p><label htmlFor="datenschutz" className="cursor-pointer">Ich habe die</label>{' '}
      <button type="button" onClick={() => setOpen(true)} className="font-bold underline decoration-honey-500 decoration-2 underline-offset-4">Datenschutzerklärung</button>{' '}<label htmlFor="datenschutz" className="cursor-pointer">gelesen und bin damit einverstanden.</label></p>
      {open && <Modal title={LEGAL.datenschutz} onClose={() => setOpen(false)}><LegalText page="datenschutz" /></Modal>}
    </div>
  )
}

export function LegalState({ body }: { body: string }) {
  const blanks = openBlanks(body).length
  if (!body.trim()) return <Badge tone="red">Fehlt noch</Badge>
  if (blanks) return <Badge tone="red">{blanks === 1 ? 'Eine Stelle offen' : `${blanks} Stellen offen`}</Badge>
  return <Badge tone="green">Ausgefüllt</Badge>
}

/** Verwaltung: Texte bearbeiten */
export function LegalAdmin() {
  const state = useLoad(() => q<LegalPage[]>(supabase.from('legal_pages').select('*')), [])
  const [edit, setEdit] = useState<LegalPage | null>(null)
  return (
    <>
      <p className="text-ink-soft">Beide Texte sind auch ohne Anmeldung sichtbar, zum Beispiel auf der Anmeldeseite. Lass sie vor dem Start rechtlich prüfen.</p>
      <Loaded state={state}>
        {(list) => (
          <div className="grid gap-3 sm:grid-cols-2">
            {(Object.keys(LEGAL) as LegalKey[]).map((key) => {
              const page = list.find((p) => p.key === key)
              return page && (
                <Card key={key}>
                  <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-xl font-extrabold">{LEGAL[key]}</h2><LegalState body={page.body} /></div>
                  {page.body.trim() && <p className="mt-1 text-sm text-ink-soft">Zuletzt geändert am {fmtDate(page.updated_at)}</p>}
                  <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2">
                    <Button onClick={() => setEdit(page)}><LuPencil className="size-5" /> {page.body.trim() ? 'Bearbeiten' : 'Ausfüllen'}</Button>
                    <Link to={`/${key}`} className="inline-flex min-h-12 items-center font-bold underline decoration-honey-500 decoration-2 underline-offset-4">Ansehen</Link>
                  </div>
                </Card>
              )
            })}
          </div>
        )}
      </Loaded>
      {edit && <LegalForm page={edit} onClose={() => setEdit(null)} onSaved={state.reload} />}
    </>
  )
}

function LegalForm({ page, onClose, onSaved }: { page: LegalPage; onClose: () => void; onSaved: () => void }) {
  // Beim ersten Mal startet das Feld mit der Vorlage
  const [text, setText] = useState(page.body.trim() ? page.body : TEMPLATES[page.key])
  const blanks = openBlanks(text)
  const save = async () => {
    await q(supabase.from('legal_pages').update({ body: text.trim(), updated_at: new Date().toISOString() }).eq('key', page.key).select().single())
    toast(`${LEGAL[page.key]} gespeichert`)
    onSaved()
  }
  const reset = async () => {
    if (await confirmAction('Vorlage einsetzen?', 'Dein bisheriger Text in diesem Fenster wird ersetzt.', 'Vorlage einsetzen')) setText(TEMPLATES[page.key])
  }
  return (
    <FormModal title={LEGAL[page.key]} onSave={save} onClose={onClose}>
      <p className="text-ink-soft">Ersetze alle Stellen in eckigen Klammern und lösche, was nicht zutrifft. Eine Zeile, die mit „# “ beginnt, wird zur Überschrift.</p>
      <TextArea label="Text" required rows={14} maxLength={50000} value={text} onChange={setText} />
      {blanks.length > 0 && <p className="rounded-xl bg-alarm-soft p-3 font-semibold text-alarm [overflow-wrap:anywhere]">Noch offen: {[...new Set(blanks)].join(', ')}</p>}
      {text !== TEMPLATES[page.key] && <Button variant="ghost" onClick={reset}>Vorlage neu einsetzen</Button>}
    </FormModal>
  )
}
