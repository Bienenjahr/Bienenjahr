// Meldet fällige Erinnerungen. Wird einmal am Tag von einem Zeitplan aufgerufen (siehe README), nicht aus der App.
import { check, db } from '../_shared/util.ts'
import { deliver } from '../_shared/deliver.ts'

/** Am Tag vorher: alle im Verein, die Benachrichtigungen zu Terminen eingeschaltet und nicht abgesagt haben */
async function remindEvents(today: string) {
  const next = new Date(`${today}T12:00:00Z`)
  next.setUTCDate(next.getUTCDate() + 1)
  // Erst beanspruchen, dann senden: So kommt jede Terminerinnerung nur einmal.
  const events = check(await db.from('events').update({ reminded_at: new Date().toISOString() })
    .eq('event_date', next.toISOString().slice(0, 10)).is('reminded_at', null).select('id, title, event_time, location, club_id')) as { id: string; title: string; event_time: string | null; location: string | null; club_id: string }[]
  for (const e of events) {
    try {
      const members = check(await db.from('user_roles').select('user_id').eq('club_id', e.club_id)) as { user_id: string }[]
      if (!members.length) continue
      const wants = check(await db.from('profiles').select('id').eq('status', 'active').eq('notify_events', true).in('id', members.map((m) => m.user_id))) as { id: string }[]
      const answers = check(await db.from('event_rsvps').select('user_id, status').eq('event_id', e.id)) as { user_id: string; status: string }[]
      const said = new Map(answers.map((a) => [a.user_id, a.status]))
      const details = [e.event_time && `${e.event_time.slice(0, 5)} Uhr`, e.location].filter(Boolean).join(', ')
      const send = (to: string[], body: string) => (to.length ? deliver(to, { title: `Morgen: ${e.title}`.slice(0, 200), body: body.slice(0, 180), path: '/verein' }, e.club_id) : undefined)
      await send(wants.filter((p) => said.get(p.id) === 'attending').map((p) => p.id), details || 'Du hast zugesagt.')
      await send(wants.filter((p) => !said.has(p.id)).map((p) => p.id), [details, 'Kommst du? Sag kurz zu oder ab.'].filter(Boolean).join('. '))
    } catch (x) {
      console.error(x)
      await db.from('events').update({ reminded_at: null }).eq('id', e.id)
    }
  }
}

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
    await remindEvents(today)
    await watch(true, `${sent} Mitglieder erinnert`)
    return Response.json({ sent })
  } catch (e) {
    console.error(e)
    await watch(false, 'Fehler beim Versand')
    return new Response('Fehler', { status: 500 })
  }
})
