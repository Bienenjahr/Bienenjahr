// Meldet fällige Erinnerungen. Wird einmal am Tag von einem Zeitplan aufgerufen (siehe README), nicht aus der App.
import { check, db } from '../_shared/util.ts'
import { deliver } from '../_shared/deliver.ts'

/** Hält den Lauf fest und sagt den Global Admins Bescheid, wenn eine Sicherung fehlt oder der Platz knapp wird */
async function watch(ok: boolean, note: string) {
  try {
    const problems = check(await db.rpc('system_check', { _ok: ok, _note: note })) as string[]
    if (!problems.length) return
    const admins = check(await db.from('user_roles').select('user_id').eq('role', 'global_admin')) as { user_id: string }[]
    await deliver(admins.map((a) => a.user_id), { title: 'Bitte die App prüfen', body: problems.join(' ').slice(0, 180), path: '/verwaltung/zustand' }, null)
  } catch (e) {
    console.error(e)
  }
}

Deno.serve(async (req) => {
  const secret = Deno.env.get('CRON_SECRET') ?? ''
  if (secret.length < 16 || req.headers.get('x-cron-secret') !== secret) return new Response('Kein Zugriff', { status: 401 })
  try {
    const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date())
    // Erst beanspruchen, dann senden: So meldet sich jede Erinnerung nur einmal.
    const due = check(await db.from('reminders').update({ notified_at: new Date().toISOString() })
      .lte('due_on', today).is('done_at', null).is('notified_at', null).select('id, owner_id, title')) as { id: string; owner_id: string; title: string }[]
    const byOwner = new Map<string, string[]>()
    due.forEach((r) => byOwner.set(r.owner_id, [...(byOwner.get(r.owner_id) ?? []), r.title]))
    let sent = 0
    for (const [owner, titles] of byOwner) {
      try {
        const p = check(await db.from('profiles').select('status').eq('id', owner).single())!
        if (p.status !== 'active') continue
        await deliver([owner], {
          title: titles.length === 1 ? 'Erinnerung' : `${titles.length} Erinnerungen`, body: titles.join(', ').slice(0, 180), path: '/erinnerungen',
        }, null)
        sent++
      } catch (e) {
        console.error(e)
        await db.from('reminders').update({ notified_at: null }).in('id', due.filter((r) => r.owner_id === owner).map((r) => r.id))
      }
    }
    await watch(true, `${sent} Mitglieder erinnert`)
    return Response.json({ sent })
  } catch (e) {
    console.error(e)
    await watch(false, 'Fehler beim Versand')
    return new Response('Fehler', { status: 500 })
  }
})
