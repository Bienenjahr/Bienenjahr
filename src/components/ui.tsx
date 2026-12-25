import type { Role } from '../lib/types'
import { useEffect, useId, useRef, useState } from 'react'
import type { ChangeEvent, FormEvent, ReactNode } from 'react'
import { LuCheck, LuLoaderCircle, LuSearch, LuTriangleAlert, LuX } from 'react-icons/lu'
import { useImageUrl } from '../lib/data'
import type { Bucket } from '../lib/data'
import { errorText } from '../lib/format'

export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ')

// ------------------------------------------------------------ Knöpfe
const VARIANTS = {
  primary: 'bg-honey-400 text-ink hover:bg-honey-300',
  dark: 'bg-ink text-honey-50 hover:bg-ink-soft',
  soft: 'bg-honey-100 text-ink hover:bg-honey-200',
  danger: 'bg-alarm text-white hover:opacity-90',
  ghost: 'text-ink hover:bg-honey-100',
}
export function Button({ variant = 'primary', busy, full, className, children, type = 'button', disabled, onClick, label }: {
  variant?: keyof typeof VARIANTS
  busy?: boolean
  full?: boolean
  className?: string
  children: ReactNode
  type?: 'button' | 'submit'
  disabled?: boolean
  onClick?: () => void
  label?: string
}) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      disabled={disabled || busy}
      onClick={onClick}
      className={cx(
        '[&_svg]:shrink-0 inline-flex min-h-12 min-w-12 items-center shrink-0 justify-center gap-2 rounded-xl px-4 text-base font-bold transition-colors disabled:opacity-55',
        VARIANTS[variant], full && 'w-full', className,
      )}
    >
      {busy && <LuLoaderCircle className="size-5 animate-spin" aria-hidden />}
      {children}
    </button>
  )
}

// ------------------------------------------------------------ Formularfelder
const INPUT = 'block w-full min-h-12 rounded-xl border-2 border-honey-200 bg-white px-3 py-2 text-base text-ink placeholder:text-ink-soft/60 focus:border-honey-500 disabled:bg-honey-50'

type Change = (value: string) => void
interface FieldProps { label: string; hint?: string; value: string; onChange: Change; required?: boolean; disabled?: boolean }

function Label({ id, label, required, hint, children }: { id: string; label: string; required?: boolean; hint?: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1 block font-bold">
        {label}
        {required && <span className="font-normal text-ink-soft"> (Pflichtfeld)</span>}
      </label>
      {children}
      {hint && <p id={`${id}-hint`} className="mt-1 text-sm text-ink-soft">{hint}</p>}
    </div>
  )
}
export function TextField({ type = 'text', decimal, suffix, autoComplete, minLength, maxLength = 200, placeholder, ...p }: FieldProps & {
  type?: string
  decimal?: boolean
  suffix?: string
  autoComplete?: string
  minLength?: number
  maxLength?: number
  placeholder?: string
}) {
  const id = useId()
  return (
    <Label id={id} {...p}>
      <div className="relative">
        <input
          id={id} type={type} value={p.value} required={p.required} disabled={p.disabled} autoComplete={autoComplete}
          minLength={minLength} maxLength={type === 'text' ? maxLength : undefined} placeholder={placeholder}
          inputMode={decimal ? 'decimal' : undefined} aria-describedby={p.hint ? `${id}-hint` : undefined}
          onChange={(e: ChangeEvent<HTMLInputElement>) => p.onChange(e.target.value)}
          className={cx(INPUT, suffix && 'pr-14')}
        />
        {suffix && <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-ink-soft">{suffix}</span>}
      </div>
    </Label>
  )
}
export function TextArea({ rows = 3, maxLength = 5000, ...p }: FieldProps & { rows?: number; maxLength?: number }) {
  const id = useId()
  return (
    <Label id={id} {...p}>
      <textarea id={id} rows={rows} maxLength={maxLength} value={p.value} required={p.required}
        onChange={(e: ChangeEvent<HTMLTextAreaElement>) => p.onChange(e.target.value)} className={INPUT} />
    </Label>
  )
}
export function Select({ options, empty, ...p }: FieldProps & { options: Record<string, string> | string[]; empty?: string }) {
  const id = useId()
  const entries = Array.isArray(options) ? options.map((o) => [o, o]) : Object.entries(options)
  return (
    <Label id={id} {...p}>
      <select id={id} value={p.value} required={p.required} disabled={p.disabled}
        onChange={(e: ChangeEvent<HTMLSelectElement>) => p.onChange(e.target.value)} className={INPUT}>
        {empty !== undefined && <option value="">{empty}</option>}
        {entries.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </Label>
  )
}
export function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl px-1">
      <input type="checkbox" checked={checked} onChange={(e: ChangeEvent<HTMLInputElement>) => onChange(e.target.checked)}
        className="size-6 shrink-0 accent-honey-500" />
      <span>{label}</span>
    </label>
  )
}
export function SearchField({ value, onChange, label }: { value: string; onChange: Change; label: string }) {
  return (
    <div className="relative">
      <LuSearch className="absolute left-3 top-3.5 size-5 text-ink-soft" aria-hidden />
      <input type="search" value={value} aria-label={label} placeholder={label}
        onChange={(e: ChangeEvent<HTMLInputElement>) => onChange(e.target.value)} className={cx(INPUT, 'pl-11')} />
    </div>
  )
}
export function FilePick({ label, multiple, busy, onFiles }: { label: string; multiple?: boolean; busy?: boolean; onFiles: (files: File[]) => void }) {
  return (
    <label className={cx('relative inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-xl bg-honey-100 px-4 font-bold hover:bg-honey-200 focus-within:outline-3 focus-within:outline-ink', busy && 'opacity-55')}>
      {busy && <LuLoaderCircle className="size-5 animate-spin" aria-hidden />}
      {label}
      <input type="file" accept="image/*" multiple={multiple} disabled={busy} className="absolute inset-0 cursor-pointer opacity-0"
        onChange={(e: ChangeEvent<HTMLInputElement>) => {
          const files = Array.from(e.target.files ?? [])
          e.target.value = ''
          if (files.length) onFiles(files)
        }} />
    </label>
  )
}

/** Formularzustand: set('name') liefert den passenden onChange */
export function useForm<T extends object>(initial: T) {
  const [f, setF] = useState(initial)
  return { f, setF, set: <K extends keyof T>(key: K) => (value: T[K]) => setF((old: T) => ({ ...old, [key]: value })) }
}

/** Führt eine Aktion mit Ladeanzeige und deutscher Fehlermeldung aus */
export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const lock = useRef(false)
  const run = async (action: () => Promise<unknown>, inline = false) => {
    if (lock.current) return false
    lock.current = true
    setBusy(true)
    setError(null)
    try {
      await action()
      return true
    } catch (e) {
      if (inline) setError(errorText(e))
      else toast(errorText(e), 'error')
      return false
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  return { busy, error, run }
}

// ------------------------------------------------------------ Zustände
export function Loading({ text = 'Wird geladen …' }: { text?: string }) {
  return (
    <div role="status" className="flex items-center justify-center gap-3 py-12 text-ink-soft">
      <LuLoaderCircle className="size-6 animate-spin text-honey-500" aria-hidden /> {text}
    </div>
  )
}
export function ErrorBox({ text, retry }: { text: string; retry?: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl bg-alarm-soft p-4 text-alarm">
      <LuTriangleAlert className="size-6 shrink-0" aria-hidden />
      <p className="min-w-0 flex-1 font-semibold">{text}</p>
      {retry && <Button variant="danger" onClick={retry}>Erneut versuchen</Button>}
    </div>
  )
}
export function Empty({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-honey-300 px-5 py-8 text-center">
      <svg viewBox="0 0 60 44" className="h-14" aria-hidden>
        <path d="M20 2l12 7v14l-12 7-12-7V9z" className="fill-honey-200" /><path d="M44 16l12 7v14l-12 7-12-7V23z" className="fill-honey-400" />
      </svg>
      <h3 className="text-lg font-extrabold">{title}</h3>
      <p className="max-w-md text-ink-soft">{text}</p>
      {children}
    </div>
  )
}
/** Zeigt Lade-, Fehler- oder Inhaltszustand eines useLoad-Ergebnisses */
export function Loaded<T>({ state, children, text }: {
  state: { data: T | null; error: string | null; loading: boolean; reload: () => void }
  children: (data: T) => ReactNode
  text?: string
}) {
  if (state.error) return <ErrorBox text={state.error} retry={state.reload} />
  if (state.data === null) return <Loading text={text} />
  return <>{children(state.data)}</>
}

// ------------------------------------------------------------ Anzeige
export const Card = ({ children, className }: { children: ReactNode; className?: string }) => (
  <section className={cx('min-w-0 rounded-2xl bg-white p-4 ring-1 ring-honey-200 sm:p-5', className)}>{children}</section>
)
const TONES = {
  active: 'bg-white text-leaf ring-1 ring-inset ring-leaf', hive: 'bg-honey-400 text-ink', split: 'bg-leaf text-white', water: 'bg-water text-water-ink', peach: 'bg-peach text-peach-ink', alarm: 'bg-alarm text-white',
  honey: 'bg-honey-100 text-honey-700', green: 'bg-leaf-soft text-leaf', red: 'bg-alarm-soft text-alarm', grey: 'bg-stone-200 text-stone-700',
}
export const Badge = ({ tone = 'honey', children }: { tone?: keyof typeof TONES; children: ReactNode }) => (
  <span className={cx('inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-sm font-bold', TONES[tone])}>{children}</span>
)
export function Tabs<K extends string>({ tabs, value, onChange, label }: { tabs: Record<K, string>; value: K; onChange: (k: K) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1 rounded-2xl bg-honey-100 p-1">
      {(Object.entries(tabs) as [K, string][]).map(([k, l]) => (
        <button key={k} type="button" aria-pressed={k === value} onClick={() => onChange(k)}
          className={cx('min-h-12 min-w-0 flex-auto rounded-xl px-2 font-bold', k === value ? 'bg-ink text-honey-50' : 'hover:bg-honey-200')}>
          {l}
        </button>
      ))}
    </div>
  )
}
export function Photo({ bucket, path, alt, className }: { bucket: Bucket; path: string; alt: string; className?: string }) {
  const url = useImageUrl(bucket, path)
  return url ? <img src={url} alt={alt} loading="lazy" className={cx('object-cover', className)} />
    : <div className={cx('animate-pulse bg-honey-100', className)} role="img" aria-label={`${alt} wird geladen`} />
}
/** Kennzeichnung für Admins, am Profilbild oder neben dem Namen */
export const AdminTag = ({ role, className }: { role?: Role | null; className?: string }) => (role === 'admin' || role === 'global_admin'
  ? <span className={cx('inline-block whitespace-nowrap rounded-full bg-ink px-2 py-0.5 text-xs font-extrabold leading-tight text-honey-400', className)}>{role === 'global_admin' ? 'Global Admin' : 'Admin'}</span> : null)
export function Avatar({ role, ...image }: { bucket?: Bucket; path: string | null; name: string; className?: string; role?: Role | null }) {
  if (role !== 'admin' && role !== 'global_admin') return <Picture {...image} />
  return (
    <span className="relative inline-block shrink-0 pb-2">
      <Picture {...image} />
      <AdminTag role={role} className="absolute bottom-0 left-1/2 -translate-x-1/2 ring-2 ring-white" />
    </span>
  )
}
function Picture({ bucket = 'avatars', path, name, className = 'size-16' }: { bucket?: Bucket; path: string | null; name: string; className?: string }) {
  if (path) return <Photo bucket={bucket} path={path} alt={`Foto von ${name}`} className={cx('shrink-0 rounded-full', className)} />
  const initials = name.split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join('').toUpperCase()
  return <div aria-hidden className={cx('flex shrink-0 items-center justify-center rounded-full bg-honey-300 text-xl font-extrabold', className)}>{initials || '?'}</div>
}

// ------------------------------------------------------------ Dialoge
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    document.documentElement.style.overflow = 'hidden'
    return () => {
      dialog.close()
      document.documentElement.style.overflow = ''
    }
  }, [])
  return (
    <dialog ref={ref} aria-label={title} onCancel={(e: Event | any) => { if (e.target === ref.current) { e.preventDefault(); onClose() } }}
      className="m-0 mt-auto max-h-[92dvh] w-full max-w-none overflow-y-auto overscroll-contain rounded-t-3xl bg-honey-50 p-0 text-ink backdrop:bg-ink/50 sm:m-auto sm:max-w-xl sm:rounded-3xl">
      <div className="sticky top-0 on-dark z-10 flex items-center gap-3 bg-ink text-honey-400 py-2 pl-5 pr-2">
        <h2 className="min-w-0 flex-1 text-xl font-extrabold">{title}</h2>
        <button type="button" onClick={onClose} aria-label="Schließen" className="flex size-12 items-center justify-center rounded-xl hover:bg-white/10"><LuX className="size-6" /></button>
      </div>
      <div className="p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">{children}</div>
    </dialog>
  )
}
/** Standardformular im Dialog: speichert, meldet Fehler im Dialog, schließt bei Erfolg */
export function FormModal({ title, danger, submit = 'Speichern', cancel = 'Abbrechen', onSave, onClose, children }: {
  title: string; danger?: boolean; submit?: string; cancel?: string; onSave: () => Promise<unknown>; onClose: () => void; children: ReactNode
}) {
  const { busy, error, run } = useAction()
  return (
    <Modal title={title} onClose={() => { if (!busy) onClose() }}>
      <form className="grid gap-4" onSubmit={async (e: FormEvent) => { e.preventDefault(); if (await run(onSave, true)) onClose() }}>
        {children}
        {error && <div ref={(el: HTMLDivElement | null) => { el?.scrollIntoView({ block: 'center' }) }}><ErrorBox text={error} /></div>}
        <div className="flex gap-3">
          <Button variant="ghost" onClick={onClose} disabled={busy}>{cancel}</Button>
          <Button type="submit" variant={danger ? 'danger' : 'primary'} busy={busy} className="flex-1">{submit}</Button>
        </div>
      </form>
    </Modal>
  )
}

interface Ask { title: string; text: string; action: string; variant: 'danger' | 'primary'; resolve: (ok: boolean) => void }
let showAsk: ((a: Ask | null) => void) | null = null
/** Rückfrage vor endgültigen Aktionen */
export const confirmAction = (title: string, text: string, action = 'Löschen', variant: 'danger' | 'primary' = 'danger') =>
  new Promise<boolean>((resolve) => showAsk?.({ title, text, action, variant, resolve }))

interface ToastMsg { id: number; text: string; tone: 'ok' | 'error' }
let showToast: ((t: ToastMsg) => void) | null = null
export const toast = (text: string, tone: 'ok' | 'error' = 'ok') => showToast?.({ id: Date.now() + Math.random(), text, tone })

export function Overlays() {
  const [ask, setAsk] = useState<Ask | null>(null)
  const [msg, setMsg] = useState<ToastMsg | null>(null)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { showAsk = setAsk; showToast = setMsg }, [])
  useEffect(() => {
    if (!msg) return
    box.current?.showPopover?.() // liegt damit auch über offenen Dialogen
    const t = setTimeout(() => setMsg(null), msg.tone === 'error' ? 7000 : 3500)
    return () => clearTimeout(t)
  }, [msg])
  const answer = (ok: boolean) => { ask?.resolve(ok); setAsk(null) }
  return (
    <>
      {ask && (
        <Modal title={ask.title} onClose={() => answer(false)}>
          <p className="mb-5">{ask.text}</p>
          <div className="flex gap-3">
            <Button variant="ghost" onClick={() => answer(false)}>Abbrechen</Button>
            <Button variant={ask.variant} className="flex-1" onClick={() => answer(true)}>{ask.action}</Button>
          </div>
        </Modal>
      )}
      {msg && (
        <div key={msg.id} ref={box} popover="manual" role={msg.tone === 'error' ? 'alert' : 'status'}
          className={cx('fixed inset-x-4 bottom-24 top-auto m-0 mx-auto w-auto max-w-md rounded-xl border-0 p-4 font-bold text-white shadow-lg md:bottom-6', msg.tone === 'error' ? 'bg-alarm' : 'bg-ink')}>
          <span className="flex items-center gap-3">
            {msg.tone === 'error' ? <LuTriangleAlert className="size-5 shrink-0" /> : <LuCheck className="size-5 shrink-0" />}{msg.text}
          </span>
        </div>
      )}
    </>
  )
}
