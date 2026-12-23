import { useState } from 'react'
import type { ChangeEvent, ReactNode } from 'react'
import { LuListPlus, LuLockKeyhole, LuPackageCheck, LuPencil, LuPlus, LuTrash2 } from 'react-icons/lu'
import { useMe } from '../lib/auth'
import { q, useLoad } from '../lib/data'
import { fmtNum, numText, requireNum } from '../lib/format'
import { supabase } from '../lib/supabase'
import { UNITS } from '../lib/types'
import type { InventoryItem, ShoppingItem } from '../lib/types'
import { Button, Card, confirmAction, cx, Empty, FormModal, Loaded, Select, TextField, toast, useAction, useForm } from '../components/ui'

export const PrivateNote = ({ children }: { children: ReactNode }) => (
  <p className="flex items-center gap-3 rounded-xl bg-leaf-soft p-3 font-bold text-leaf"><LuLockKeyhole className="size-5 shrink-0" aria-hidden /> <span>{children}</span></p>
)

/** Legt einen Artikel aus dem Bestand auf die Liste, mit der Menge, die bis zum Mindestbestand fehlt */
export const shoppingRow = (i: InventoryItem) => ({
  name: i.name, unit: i.unit, inventory_item_id: i.id, quantity: i.min_stock > i.quantity ? Math.round((i.min_stock - i.quantity) * 100) / 100 : 1,
})

export function Shopping() {
  const { me } = useMe()
  const [edit, setEdit] = useState<ShoppingItem | 'new' | null>(null)
  const { busy, run } = useAction()
  const state = useLoad(async () => {
    const [items, stock] = await Promise.all([
      q<ShoppingItem[]>(supabase.from('shopping_items').select('*').eq('owner_id', me.id).order('done').order('name')),
      q<InventoryItem[]>(supabase.from('inventory_items').select('*').eq('owner_id', me.id).order('name')),
    ])
    const listed = new Set(items.map((i) => i.inventory_item_id))
    return { items, missing: stock.filter((i) => i.quantity < i.min_stock && !listed.has(i.id)) }
  }, [me.id])

  const act = (action: () => Promise<unknown>, done?: string) => run(async () => {
    await action()
    if (done) toast(done)
    await state.reload()
  })
  const finish = async (count: number) => {
    if (!(await confirmAction('Einkauf abschließen?', `${count === 1 ? 'Ein abgehakter Artikel verschwindet' : `${count} abgehakte Artikel verschwinden`} von der Liste. Was aus deinem Bestand stammt, wird dort dazugezählt.`, 'Abschließen'))) return
    await run(async () => {
      const booked = await q<number>(supabase.rpc('finish_shopping'))
      toast(booked ? `Einkauf abgeschlossen, ${booked === 1 ? 'ein Artikel' : `${booked} Artikel`} im Bestand ergänzt` : 'Einkauf abgeschlossen')
      await state.reload()
    })
  }
  return (
    <>
      <PrivateNote>Nur du siehst deine Einkaufsliste.</PrivateNote>
      <Loaded state={state} text="Einkaufsliste wird geladen …">
        {({ items, missing }) => {
          const bought = items.filter((i) => i.done).length
          return (
            <>
              <div className="flex flex-wrap gap-2">
                <Button className="flex-1" onClick={() => setEdit('new')}><LuPlus className="size-5" /> Artikel</Button>
                {missing.length > 0 && (
                  <Button variant="soft" className="flex-1" busy={busy} onClick={() => act(() => q(supabase.from('shopping_items').insert(missing.map(shoppingRow))), 'Fehlendes übernommen')}>
                    <LuListPlus className="size-5" /> Fehlendes übernehmen ({missing.length})
                  </Button>
                )}
              </div>
              {items.length ? (
                <Card className="py-1!">
                  <ul>
                    {items.map((i) => (
                      <li key={i.id} className="flex items-center gap-1 border-b border-honey-200 last:border-0">
                        <label className="flex min-h-16 min-w-0 flex-1 cursor-pointer items-center gap-3 py-2">
                          <input type="checkbox" checked={i.done} disabled={busy} className="size-7 shrink-0 accent-honey-500"
                            onChange={(e: ChangeEvent<HTMLInputElement>) => { const done = e.target.checked; act(() => q(supabase.from('shopping_items').update({ done }).eq('id', i.id))) }} />
                          <span className={cx('min-w-0 [overflow-wrap:anywhere]', i.done && 'text-ink-soft line-through')}>
                            <span className="block text-lg font-extrabold leading-snug">{i.name}</span>
                            {fmtNum(i.quantity)} {i.unit}
                          </span>
                        </label>
                        <Button variant="ghost" className="px-0!" label={`${i.name} bearbeiten`} onClick={() => setEdit(i)}><LuPencil className="size-5" /></Button>
                        <Button variant="ghost" className="px-0!" label={`${i.name} entfernen`} disabled={busy} onClick={() => act(() => q(supabase.from('shopping_items').delete().eq('id', i.id)))}><LuTrash2 className="size-5" /></Button>
                      </li>
                    ))}
                  </ul>
                </Card>
              ) : (
                <Empty title="Deine Einkaufsliste ist leer" text={missing.length ? 'In deinem Bestand ist etwas knapp. Übernimm es mit einem Tipp oder trage selbst etwas ein.' : 'Trage ein, was du für deine Imkerei besorgen möchtest.'} />
              )}
              {bought > 0 && <Button full variant="dark" busy={busy} onClick={() => finish(bought)}><LuPackageCheck className="size-5" /> Einkauf abschließen ({bought})</Button>}
            </>
          )
        }}
      </Loaded>
      {edit && <ShoppingForm item={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={state.reload} />}
    </>
  )
}

function ShoppingForm({ item, onClose, onSaved }: { item: ShoppingItem | null; onClose: () => void; onSaved: () => void }) {
  const { f, set } = useForm({ name: item?.name ?? '', quantity: numText(item?.quantity ?? 1), unit: item?.unit ?? 'Stück' })
  const linked = Boolean(item?.inventory_item_id)
  const save = async () => {
    const row = { name: f.name.trim(), unit: f.unit, quantity: requireNum(f.quantity, 'Menge', { min: 0.01 }) }
    await q(item ? supabase.from('shopping_items').update(row).eq('id', item.id) : supabase.from('shopping_items').insert(row))
    toast('Einkaufsliste gespeichert')
    onSaved()
  }
  return (
    <FormModal title={item ? 'Eintrag bearbeiten' : 'Auf die Einkaufsliste'} onSave={save} onClose={onClose}>
      <TextField label="Artikel" required maxLength={100} value={f.name} onChange={set('name')} />
      <div className="grid grid-cols-2 gap-4">
        <TextField label="Menge" decimal value={f.quantity} onChange={set('quantity')} />
        {/* Bei Artikeln aus dem Bestand muss die Einheit gleich bleiben, sonst stimmt die Buchung nicht. */}
        <Select label="Einheit" options={UNITS} disabled={linked} value={f.unit} onChange={set('unit')} />
      </div>
    </FormModal>
  )
}
