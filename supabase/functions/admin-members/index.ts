// Mitglieder einladen, sperren, entsperren und löschen: nur für Admins. Das eigene Konto löschen: jede Person selbst.
import { adminOf, APP_URL, check, db, Fail, isAdmin, serve } from '../_shared/util.ts'

async function removeFiles(bucket: string, folder: string) {
  for (;;) {
    const files = check(await db.storage.from(bucket).list(folder, { limit: 100 }))
    if (!files?.length) return
    check(await db.storage.from(bucket).remove(files.map((f) => `${folder}/${f.name}`)))
  }
}

/** Bilder aus nie veröffentlichten Glossarbeiträgen; veröffentlichte Beiträge bleiben ohne Namen stehen */
async function removeDraftPhotos(folder: string) {
  const names: string[] = []
  for (let offset = 0; ; offset += 100) {
    const files = check(await db.storage.from('glossary').list(folder, { limit: 100, offset }))
    names.push(...(files ?? []).map((f) => `${folder}/${f.name}`))
    if ((files?.length ?? 0) < 100) break
  }
  const unused: string[] = []
  for (const path of names) if (!check(await db.from('glossary_entries').select('id').contains('blocks', JSON.stringify([{ path }])).limit(1))!.length) unused.push(path)
  for (let i = 0; i < unused.length; i += 100) check(await db.storage.from('glossary').remove(unused.slice(i, i + 100)))
}

/** Löscht Konto, Daten und Dateien. Geht es schief, bleibt ein selbst gelöschtes Konto nutzbar (retry), damit man es noch einmal versuchen kann. */
async function removeAccount(id: string, retry: boolean) {
  // Zuerst sperren: löst den Schutz des letzten Admins aus, bevor Dateien verschwinden.
  check(await db.from('profiles').update({ status: 'blocked' }).eq('id', id).select().single())
  try {
    await removeFiles('avatars', id)
    await removeFiles('hive-photos', id)
    await removeFiles('ads', id)
    await removeDraftPhotos(id)
    check(await db.auth.admin.deleteUser(id))
  } catch (e) {
    if (retry) await db.from('profiles').update({ status: 'active' }).eq('id', id)
    throw e
  }
}

serve(async (body, caller) => {
  if (body.action === 'delete_self') {
    // Nur kurz nach Eingabe des Passworts: Ein entsperrtes Handy allein genügt nicht.
    const { user } = check(await db.auth.admin.getUserById(caller.id))!
    if (!(Date.now() - Date.parse(user?.last_sign_in_at ?? '') < 5 * 60_000)) throw new Fail('LOGIN_AGAIN', 403)
    // Ein Verein soll nicht ohne eigenen Admin zurückbleiben. Den letzten Global Admin schützt die Datenbank.
    if (caller.role === 'admin') {
      const others = check(await db.from('user_roles').select('user_id').eq('role', 'admin').eq('club_id', caller.club))!.map((r) => r.user_id).filter((x) => x !== caller.id)
      if (!check(await db.from('profiles').select('id').eq('status', 'active').in('id', others))!.length) throw new Fail('LAST_ADMIN', 409)
    }
    await removeAccount(caller.id, true)
    return { ok: true }
  }
  if (!isAdmin(caller.role)) throw new Fail('42501', 403)

  if (body.action === 'invite') {
    const { email, full_name, role } = body
    if (typeof email !== 'string' || !/^\S+@\S+\.\S+$/.test(email)) throw new Fail('email_address_invalid')
    if (!['standard', 'pay', 'pay2', 'unlimited', 'club', 'admin', 'global_admin'].includes(role)) throw new Fail('BAD_REQUEST')
    // Admins laden nur in den eigenen Verein ein, Global Admins wählen den Verein.
    if (caller.role !== 'global_admin' && role === 'global_admin') throw new Fail('GLOBAL_ONLY', 403)
    if (caller.role !== 'global_admin' && role !== 'club' && role !== 'admin') throw new Fail('42501', 403)
    const club_id = caller.role === 'global_admin' ? body.club_id || null : caller.club
    if ((role === 'club' || role === 'admin') && !club_id) throw new Fail('CLUB_REQUIRED')
    if (club_id && !check(await db.from('clubs').select('id').eq('id', club_id).maybeSingle())) throw new Fail('CLUB_REQUIRED')
    const { data, error } = await db.auth.admin.inviteUserByEmail(email, {
      redirectTo: `${APP_URL}/passwort-neu`,
      data: { full_name: String(full_name ?? '').slice(0, 120) },
    })
    if (error) throw new Fail(error.code ?? 'INVITE_FAILED', 400)
    check(await db.from('user_roles').update({ role, club_id }).eq('user_id', data.user.id).select())
    return { ok: true }
  }

  const id = body.user_id
  if (typeof id !== 'string') throw new Fail('BAD_REQUEST')
  if (id === caller.id) throw new Fail('SELF', 409)
  // Sperren oder Löschen nähme einem Global Admin die Rolle auf Umwegen: nur für Global Admins.
  const target = check(await db.from('user_roles').select('role, club_id').eq('user_id', id).single())!
  if (target.role === 'global_admin' && caller.role !== 'global_admin') throw new Fail('GLOBAL_ONLY', 403)
  if (!adminOf(caller, target.club_id)) throw new Fail('42501', 403) // Mitglieder anderer Vereine sind tabu

  if (body.action === 'block' || body.action === 'unblock') {
    const block = body.action === 'block'
    // Der Status wirkt über RLS sofort, die Sperre im Auth-System verhindert neue Anmeldungen.
    check(await db.from('profiles').update({ status: block ? 'blocked' : 'active' }).eq('id', id).select().single())
    check(await db.auth.admin.updateUserById(id, { ban_duration: block ? '876000h' : 'none' }))
    return { ok: true }
  }
  if (body.action === 'delete') {
    await removeAccount(id, false)
    return { ok: true }
  }
  throw new Fail('BAD_REQUEST')
})
