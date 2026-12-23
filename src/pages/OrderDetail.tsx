import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { LuDownload, LuLock, LuLockOpen, LuPencil, LuTrash2 } from 'react-icons/lu'
import { useMe } from '../lib/auth'
import { q, useLoad } from '../lib/data'
import { downloadCsv } from '../lib/download'
import { errorText, fmtDateTime, fmtEuro, fmtNum, isoDay, numText, parseNum, UserError } from '../lib/format'
import { navigate } from '../lib/router'
import { supabase } from '../lib/supabase'
import type { FeedItem, FeedOrder, FeedProduct } from '../lib/types'
import { Button, Card, confirmAction, Empty, Loaded, TextField, toast, useAction } from '../components/ui'
import { Page } from '../components/Layout'
import { isOpen, OrderBadge, OrderForm } from './Club'

interface Person { id: string; full_name: string; email: string; membership_number: string | null }
interface Data { order: FeedOrder; products: FeedProduct[]; items: FeedItem[]; people: Person[] }

export function OrderDetail({ id }: { id: string }) {
  const { me, clubAdmin } = useMe()
  const [editing, setEditing] = useState(false)
  const { busy, run } = useAction()
  const state = useLoad<Data>(async () => {
    const [order, products] = await Promise.all([
      q<FeedOrder>(supabase.from('feed_orders').select('*').eq('id', id).single()),
      q<FeedProduct[]>(supabase.from('feed_order_products').select('*').eq('order_id', id).order('name')),
    ])
    const amounts = supabase.from('feed_order_items').select('*').in('product_id', products.map((p) => p.id))
    const items = products.length ? await q<FeedItem[]>(clubAdmin ? amounts : amounts.eq('user_id', me.id)) : []
    const ids = [...new Set(items.map((i) => i.user_id))]
    const people = clubAdmin && ids.length
      ? await q<Person[]>(supabase.from('profiles').select('id, full_name, email, membership_number').in('id', ids).order('full_name')) : []
    return { order, products, items, people }
  }, [id, me.id, clubAdmin])

  const setStatus = async (order: FeedOrder, status: FeedOrder['status']) => {
    if (status === 'closed' && !(await confirmAction('Bestellung schließen?', 'Danach können Mitglieder ihre Mengen nicht mehr ändern. Du kannst sie später wieder öffnen.', 'Schließen'))) return
    const ok = await run(async () => {
      if (status === 'open' && new Date(order.deadline) <= new Date()) throw new UserError('Die Frist ist abgelaufen. Bearbeite zuerst die Bestellfrist.')
      await q(supabase.from('feed_orders').update({ status }).eq('id', id).select().single())
    })
    if (ok) { toast(status === 'closed' ? 'Bestellung geschlossen' : 'Bestellung wieder geöffnet'); state.reload() }
  }
  const remove = async () => {
    if (!(await confirmAction('Bestellung löschen?', 'Alle Artikel und alle eingetragenen Mengen gehen verloren.'))) return
    if (await run(() => q(supabase.from('feed_orders').delete().eq('id', id)))) { toast('Bestellung gelöscht'); navigate('/verein', true) }
  }
  return (
    <Page title={state.data?.order.title ?? 'Bestellung'} back={{ to: '/verein', label: 'Verein' }}>
      <Loaded state={state} text="Bestellung wird geladen …">
        {(d) => (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <OrderBadge order={d.order} />
              <span className="font-bold">Bestellen bis {fmtDateTime(d.order.deadline)}</span>
            </div>
            {d.order.description && <p className="max-w-prose whitespace-pre-line [overflow-wrap:anywhere]">{d.order.description}</p>}
            <MyOrder data={d} onSaved={state.reload} />
            {clubAdmin && (
              <>
                <h2 className="mt-4 text-2xl font-extrabold">Auswertung</h2>
                <Totals data={d} />
                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => exportCsv(d)} disabled={!d.items.length}><LuDownload className="size-5" /> CSV exportieren</Button>
                  <Button variant="soft" onClick={() => setEditing(true)}><LuPencil className="size-5" /> Bearbeiten</Button>
                  {d.order.status === 'open'
                    ? <Button variant="soft" busy={busy} onClick={() => setStatus(d.order, 'closed')}><LuLock className="size-5" /> Schließen</Button>
                    : <Button variant="soft" busy={busy} onClick={() => setStatus(d.order, 'open')}><LuLockOpen className="size-5" /> Wieder öffnen</Button>}
                  <Button variant="ghost" className="text-alarm!" onClick={remove}><LuTrash2 className="size-5" /> Löschen</Button>
                </div>
              </>
            )}
            {editing && <OrderForm order={d.order} products={d.products} ordered={new Set(d.items.map((i) => i.product_id))} onClose={() => setEditing(false)} onSaved={state.reload} />}
          </>
        )}
      </Loaded>
    </Page>
  )
}

function MyOrder({ data, onSaved }: { data: Data; onSaved: () => void }) {
  const { me } = useMe()
  const { busy, run } = useAction()
  const open = isOpen(data.order)
  const mine = (pid: string) => data.items.find((i) => i.product_id === pid && i.user_id === me.id)?.quantity
  const initial = () => Object.fromEntries(data.products.map((p) => [p.id, numText(mine(p.id))]))
  const [values, setValues] = useState<Record<string, string>>(initial)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setValues(initial()), [data])

  const amount = (p: FeedProduct) => { try { return parseNum(values[p.id] ?? '', p.name) ?? 0 } catch { return 0 } }
  const sum = data.products.reduce((s, p) => s + amount(p) * p.price, 0)
  const save = (e: FormEvent) => {
    e.preventDefault()
    run(async () => {
      const rows = data.products.map((p) => ({ product_id: p.id, user_id: me.id, quantity: parseNum(values[p.id] ?? '', p.name) ?? 0 }))
      const keep = rows.filter((r) => r.quantity > 0)
      const drop = rows.filter((r) => !r.quantity && mine(r.product_id)).map((r) => r.product_id)
      if (keep.length) await q(supabase.from('feed_order_items').upsert(keep, { onConflict: 'product_id,user_id' }))
      if (drop.length) {
        // Nach Fristablauf blendet RLS die Zeilen aus: dann wird nichts gelöscht, und das muss auffallen.
        const removed = await q<unknown[]>(supabase.from('feed_order_items').delete().eq('user_id', me.id).in('product_id', drop).select())
        if (removed.length < drop.length) throw { code: '42501' }
      }
      toast('Deine Mengen sind gespeichert')
      onSaved()
    })
  }
  if (!data.products.length) return <Empty title="Noch keine Artikel" text="Zu dieser Bestellung wurden noch keine Artikel eingetragen." />
  return (
    <Card>
      <form onSubmit={save}>
        <h2 className="text-xl font-extrabold">Deine Bestellung</h2>
        {!open && <p className="text-ink-soft">Die Bestellung ist geschlossen. Mengen lassen sich nicht mehr ändern.</p>}
        <ul className="my-3 grid gap-3">
          {data.products.map((p) => (
            <li key={p.id} className="grid items-end gap-x-4 gap-y-1 border-b border-honey-200 pb-3 sm:grid-cols-[1fr_12rem]">
              <TextField label={p.name} hint={`${fmtEuro(p.price)} je ${p.unit}`} decimal suffix={p.unit.length < 6 ? p.unit : undefined} placeholder="0" disabled={!open}
                value={values[p.id] ?? ''} onChange={(v) => setValues({ ...values, [p.id]: v })} />
              <p className="text-right font-bold sm:pb-8">{fmtEuro(amount(p) * p.price)}</p>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xl font-black">Summe {fmtEuro(sum)}</p>
          {open && <Button type="submit" busy={busy}>Mengen speichern</Button>}
        </div>
      </form>
    </Card>
  )
}

function Totals({ data: { products, items, people } }: { data: Data }) {
  if (!items.length) return <Empty title="Noch keine Mengen" text="Sobald Mitglieder bestellen, siehst du hier die Summen je Artikel und je Mitglied." />
  const priceOf = new Map(products.map((p) => [p.id, p.price]))
  const total = items.reduce((s, i) => s + i.quantity * priceOf.get(i.product_id)!, 0)
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Card>
        <h3 className="mb-2 text-lg font-extrabold">Je Artikel</h3>
        <ul>
          {products.map((p) => {
            const n = items.filter((i) => i.product_id === p.id).reduce((s, i) => s + i.quantity, 0)
            return <li key={p.id} className="flex justify-between gap-3 border-b border-honey-200 py-2"><span className="min-w-0">{p.name}<br /><b>{fmtNum(n)} {p.unit}</b></span><span className="font-bold">{fmtEuro(n * p.price)}</span></li>
          })}
        </ul>
        <p className="flex justify-between pt-3 text-lg font-black"><span>Gesamt</span><span>{fmtEuro(total)}</span></p>
      </Card>
      <Card>
        <h3 className="mb-2 text-lg font-extrabold">Je Mitglied</h3>
        <ul>
          {people.map((m) => {
            const own = items.filter((i) => i.user_id === m.id)
            return (
              <li key={m.id} className="flex justify-between gap-3 border-b border-honey-200 py-2">
                <span className="min-w-0"><b>{m.full_name || m.email}</b><br />
                  <span className="text-ink-soft">{own.map((i) => { const p = products.find((x) => x.id === i.product_id)!; return `${fmtNum(i.quantity)} ${p.unit} ${p.name}` }).join(', ')}</span>
                </span>
                <span className="font-bold">{fmtEuro(own.reduce((s, i) => s + i.quantity * priceOf.get(i.product_id)!, 0))}</span>
              </li>
            )
          })}
        </ul>
      </Card>
    </div>
  )
}

function exportCsv({ order, products, items, people }: Data) {
  const cents = (n: number) => Math.round(n * 100) / 100
  const rows: (string | number)[][] = [['Mitglied', 'Mitgliedsnummer', 'E-Mail', 'Artikel', 'Einheit', 'Preis in EUR', 'Menge', 'Summe in EUR']]
  for (const m of people) for (const p of products) {
    const n = items.find((i) => i.user_id === m.id && i.product_id === p.id)?.quantity
    if (n) rows.push([m.full_name, m.membership_number ?? '', m.email, p.name, p.unit, p.price, n, cents(n * p.price)])
  }
  for (const p of products) {
    const n = items.filter((i) => i.product_id === p.id).reduce((s, i) => s + i.quantity, 0)
    rows.push(['GESAMT', '', '', p.name, p.unit, p.price, cents(n), cents(n * p.price)])
  }
  downloadCsv(`${order.title.replace(/[^\p{L}\d]+/gu, '_')}_${isoDay()}.csv`, rows).catch((e: unknown) => toast(errorText(e), 'error'))
}
