import { useState } from 'react'
import { LuMapPin, LuPencil, LuPlus, LuTrash2 } from 'react-icons/lu'
import { q } from '../lib/data'
import { orNull } from '../lib/format'
import { supabase } from '../lib/supabase'
import type { Apiary, Colony } from '../lib/types'
import { PrivateNote } from './Shopping'
import { Button, confirmAction, FormModal, Modal, TextArea, TextField, toast, useAction, useForm } from '../components/ui'

export function ApiaryManager({ apiaries, colonies, onClose, onChanged }: { apiaries: Apiary[]; colonies: Colony[]; onClose: () => void; onChanged: () => void }) {
  const [edit, setEdit] = useState<Apiary | 'new' | null>(null)
  const { busy, run } = useAction()
  const remove = async (a: Apiary) => {
    if (!(await confirmAction('Standort löschen?', `„${a.name}“ wird entfernt. Die Völker dort bleiben erhalten, nur ohne Standort.`))) return
    if (await run(() => q(supabase.from('apiaries').delete().eq('id', a.id)))) { toast('Standort gelöscht'); onChanged() }
  }
  return (
    <Modal title="Standorte" onClose={onClose}>
      <div className="grid gap-4">
        <PrivateNote>Nur du siehst deine Standorte, auch Admins nicht. Wer an deinen Völkern mitarbeitet, sieht sie erst, wenn du das in den Einstellungen freigibst.</PrivateNote>
        {apiaries.length ? (
          <ul>
            {apiaries.map((a) => {
              const n = colonies.filter((c) => c.apiary_id === a.id && c.status === 'active').length
              return (
                <li key={a.id} className="flex items-center gap-2 border-b border-honey-200 py-1">
                  <LuMapPin className="size-5 shrink-0 text-honey-500" aria-hidden />
                  <span className="min-w-0 flex-1 py-1 [overflow-wrap:anywhere]"><b>{a.name}</b><br /><span className="text-sm text-ink-soft">{n === 1 ? 'Ein Volk' : `${n || 'Keine'} Völker`}{a.notes && `, ${a.notes}`}</span></span>
                  <Button variant="ghost" className="px-0!" label={`${a.name} bearbeiten`} onClick={() => setEdit(a)}><LuPencil className="size-5" /></Button>
                  <Button variant="ghost" className="px-0!" label={`${a.name} löschen`} disabled={busy} onClick={() => remove(a)}><LuTrash2 className="size-5" /></Button>
                </li>
              )
            })}
          </ul>
        ) : <p className="text-ink-soft">Lege deine Bienenstände an. Danach ordnest du jedem Volk beim Bearbeiten seinen Standort zu.</p>}
        <Button full onClick={() => setEdit('new')}><LuPlus className="size-5" /> Standort anlegen</Button>
      </div>
      {edit && <ApiaryForm item={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={onChanged} />}
    </Modal>
  )
}

function ApiaryForm({ item, onClose, onSaved }: { item: Apiary | null; onClose: () => void; onSaved: () => void }) {
  const { f, set } = useForm({ name: item?.name ?? '', notes: item?.notes ?? '' })
  return (
    <FormModal title={item ? 'Standort bearbeiten' : 'Standort anlegen'} onClose={onClose} onSave={async () => {
      const row = { name: f.name.trim(), notes: orNull(f.notes) }
      await q(item ? supabase.from('apiaries').update(row).eq('id', item.id).select().single() : supabase.from('apiaries').insert(row).select().single())
      toast('Standort gespeichert')
      onSaved()
    }}>
      <TextField label="Name" required maxLength={100} placeholder="z. B. Obstwiese am Bach" value={f.name} onChange={set('name')} />
      <TextArea label="Notiz" rows={2} maxLength={500} hint="Zum Beispiel Anfahrt oder Ansprechperson" value={f.notes} onChange={set('notes')} />
    </FormModal>
  )
}
