import { useState } from 'react'
import type { FormEvent } from 'react'
import { LuMinus, LuPencil, LuPlus, LuSettings, LuShoppingCart, LuTrash2, LuTriangleAlert } from 'react-icons/lu'
import { useMe } from '../lib/auth'
import { q, removeImages, uploadImage, useLoad } from '../lib/data'
import { fmtNum, numText, orNull, requireNum } from '../lib/format'
import { navigate } from '../lib/router'
import { supabase } from '../lib/supabase'
import { INVENTORY_CATEGORIES, STATES, UNITS } from '../lib/types'
import type { InventoryItem } from '../lib/types'
import { Avatar, Badge, Button, Card, confirmAction, Empty, FilePick, FormModal, Loaded, Select, Tabs, TextField, toast, useAction, useForm } from '../components/ui'
import { PrivateNote, Shopping, shoppingRow } from './Shopping'
import { RequestButton } from './Pay'
import { Page } from '../components/Layout'

type Tab = 'profil' | 'bestand' | 'einkauf'

export function ProfilePage({ tab }: { tab: Tab }) {
  const { isClub, role } = useMe()
  return (
    <Page title="Profil" action={<Button onClick={() => navigate('/profil/einstellungen')}><LuSettings className="size-5" /> Einstellungen</Button>}>
      <Tabs label="Bereich" tabs={{ profil: 'Daten', bestand: 'Mein Bestand', einkauf: 'Einkaufsliste' }} value={tab} onChange={(t: Tab) => navigate(t === 'profil' ? '/profil' : `/profil/${t}`)} />
      {tab === 'profil' && <><PrivateNote>Andere Mitglieder können deine Angaben hier nicht sehen, nur die Admins zur Verwaltung. Dein Name erscheint bei anderen erst, wenn du selbst etwas schreibst, zum Beispiel eine Frage.</PrivateNote><Picture /><Details />{!isClub && role !== 'unlimited' && <Card><h2 className="text-xl font-extrabold">Vereinszugang</h2><p className="mb-3 text-ink-soft">Bist du Mitglied in einem Verein? Dann frag hier den Zugang an. Der Admin deines Vereins schaltet dich frei.</p><RequestButton kind="club" variant="soft" /></Card>}</>}
      {tab === 'bestand' && <Inventory />}
      {tab === 'einkauf' && <Shopping />}
    </Page>
  )
}

function Picture() {
  const { me, role, refresh } = useMe()
  const { busy, run } = useAction()
  const save = (file: File | null) => run(async () => {
    const path = file ? await uploadImage('avatars', me.id, file, 512) : null
    await q(supabase.from('profiles').update({ avatar_path: path }).eq('id', me.id))
    if (me.avatar_path) await removeImages('avatars', [me.avatar_path])
    await refresh()
    toast(path ? 'Profilbild gespeichert' : 'Profilbild entfernt')
  })
  return (
    <Card className="flex flex-wrap items-center gap-4">
      <Avatar path={me.avatar_path} name={me.full_name} role={role} className="size-24" />
      <div className="flex flex-wrap gap-2">
        <FilePick label={me.avatar_path ? 'Bild ändern' : 'Bild hochladen'} busy={busy} onFiles={([file]) => save(file)} />
        {me.avatar_path && <Button variant="ghost" disabled={busy} onClick={() => save(null)}>Entfernen</Button>}
      </div>
    </Card>
  )
}

function Details() {
  const { me, isClub, refresh } = useMe()
  const { busy, run } = useAction()
  const { f, set } = useForm({
    name: me.full_name, state: me.federal_state ?? '', member: me.membership_number ?? '', vet: me.vet_office_number ?? '',
  })
  return (
    <Card>
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e: FormEvent) => {
        e.preventDefault()
        run(async () => {
          await q(supabase.from('profiles').update({
            full_name: f.name.trim(), federal_state: orNull(f.state), membership_number: orNull(f.member), vet_office_number: orNull(f.vet),
          }).eq('id', me.id))
          await refresh()
          toast('Profil gespeichert')
        })
      }}>
        <TextField label="Name" required autoComplete="name" maxLength={120} value={f.name} onChange={set('name')} />
        <Select label="Bundesland" options={STATES} empty="Bitte wählen" value={f.state} onChange={set('state')} />
        {isClub && <TextField label="Mitgliedsnummer" maxLength={50} value={f.member} onChange={set('member')} />}
        <TextField label="Veterinäramt-Nr." maxLength={50} value={f.vet} onChange={set('vet')} />
        <div className="sm:col-span-2"><Button type="submit" busy={busy}>Profil speichern</Button></div>
      </form>
    </Card>
  )
}

function Inventory() {
  const { me } = useMe()
  const items = useLoad(async () => {
    const [list, wanted] = await Promise.all([
      q<InventoryItem[]>(supabase.from('inventory_items').select('*').eq('owner_id', me.id).order('category').order('name')),
      q<{ inventory_item_id: string | null }[]>(supabase.from('shopping_items').select('inventory_item_id').eq('owner_id', me.id)),
    ])
    return { list, wanted: new Set(wanted.map((w) => w.inventory_item_id)) }
  }, [me.id])
  const [edit, setEdit] = useState<InventoryItem | 'new' | null>(null)
  const { busy, run } = useAction()
  const change = (item: InventoryItem, by: number) => run(async () => {
    await q(supabase.from('inventory_items').update({ quantity: Math.max(0, item.quantity + by) }).eq('id', item.id))
    await items.reload()
  })
  const buy = (item: InventoryItem) => run(async () => {
    await q(supabase.from('shopping_items').insert(shoppingRow(item)))
    toast(`${item.name} steht auf der Einkaufsliste`)
    await items.reload()
  })
  const remove = async (item: InventoryItem) => {
    if (!(await confirmAction('Artikel löschen?', `„${item.name}“ wird aus deinem Bestand entfernt.`))) return
    if (await run(() => q(supabase.from('inventory_items').delete().eq('id', item.id)))) { toast('Artikel gelöscht'); items.reload() }
  }
  return (
    <>
      <PrivateNote>Nur du siehst deinen Bestand. Andere Mitglieder und Admins haben keinen Zugriff.</PrivateNote>
      <div className="flex items-center justify-between gap-3">
        <p className="text-ink-soft">Beuten, Rähmchen, Futter und alles, was du auf Lager hast.</p>
        <Button onClick={() => setEdit('new')}><LuPlus className="size-5" /> Artikel</Button>
      </div>
      <Loaded state={items} text="Bestand wird geladen …">
        {({ list, wanted }) => list.length ? (
          <ul className="grid gap-3 sm:grid-cols-2">
            {list.map((i) => (
              <li key={i.id}>
                <Card className="grid h-full gap-2">
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <h3 className="text-lg font-extrabold [overflow-wrap:anywhere]">{i.name}</h3>
                      <p className="text-sm text-ink-soft">{i.category}, Mindestbestand {fmtNum(i.min_stock)} {i.unit}</p>
                    </div>
                    <div className="-mr-2 -mt-2 flex">
                      <Button variant="ghost" className="px-0!" label="Bearbeiten" onClick={() => setEdit(i)}><LuPencil className="size-5" /></Button>
                      <Button variant="ghost" className="px-0!" label="Löschen" onClick={() => remove(i)}><LuTrash2 className="size-5" /></Button>
                    </div>
                  </div>
                  {i.quantity < i.min_stock && <div><Badge tone="red"><LuTriangleAlert className="size-4" /> Unter Mindestbestand</Badge></div>}
                  <div className="mt-auto flex items-center gap-3">
                    <Button variant="soft" className="px-0!" label="Eins weniger" disabled={busy || i.quantity <= 0} onClick={() => change(i, -1)}><LuMinus className="size-5" /></Button>
                    <span className="min-w-0 flex-1 text-center text-xl font-extrabold">{fmtNum(i.quantity)} {i.unit}</span>
                    <Button variant="soft" className="px-0!" label="Eins mehr" disabled={busy} onClick={() => change(i, 1)}><LuPlus className="size-5" /></Button>
                  </div>
                  <Button variant="ghost" disabled={busy || wanted.has(i.id)} onClick={() => buy(i)}>
                    <LuShoppingCart className="size-5" /> {wanted.has(i.id) ? 'Steht auf der Einkaufsliste' : 'Auf die Einkaufsliste'}
                  </Button>
                </Card>
              </li>
            ))}
          </ul>
        ) : (
          <Empty title="Dein Lager ist noch leer" text="Trage Material und Futter ein. Du bekommst einen Hinweis, sobald etwas knapp wird.">
            <Button onClick={() => setEdit('new')}>Ersten Artikel anlegen</Button>
          </Empty>
        )}
      </Loaded>
      {edit && <ItemForm item={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={items.reload} />}
    </>
  )
}

function ItemForm({ item, onClose, onSaved }: { item: InventoryItem | null; onClose: () => void; onSaved: () => void }) {
  const { f, set } = useForm({
    name: item?.name ?? '', category: item?.category ?? 'Beuten', quantity: numText(item?.quantity ?? 0), unit: item?.unit ?? 'Stück', min: numText(item?.min_stock ?? 0),
  })
  const save = async () => {
    const row = {
      name: f.name.trim(), category: f.category, unit: f.unit,
      quantity: requireNum(f.quantity, 'Menge'), min_stock: requireNum(f.min, 'Mindestbestand'),
    }
    await q(item ? supabase.from('inventory_items').update(row).eq('id', item.id) : supabase.from('inventory_items').insert(row))
    toast('Bestand gespeichert')
    onSaved()
  }
  return (
    <FormModal title={item ? 'Artikel bearbeiten' : 'Artikel anlegen'} onSave={save} onClose={onClose}>
      <TextField label="Artikel" required maxLength={100} value={f.name} onChange={set('name')} />
      <Select label="Kategorie" options={INVENTORY_CATEGORIES} value={f.category} onChange={set('category')} />
      <div className="grid grid-cols-2 gap-4">
        <TextField label="Menge" decimal value={f.quantity} onChange={set('quantity')} />
        <Select label="Einheit" options={UNITS} value={f.unit} onChange={set('unit')} />
      </div>
      <TextField label="Mindestbestand" decimal hint="Fällt die Menge darunter, erscheint eine Warnung." value={f.min} onChange={set('min')} />
    </FormModal>
  )
}
