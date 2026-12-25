// Legt Mitteilungen in der App an und schickt sie als Push auf angemeldete Geräte.
// Empfänger sind nur aktive Mitglieder mit passender Profil-Einstellung, bei Vereinsinhalten nur Rolle Verein und Admin.
import { adminOf, check, db, Fail, serve } from '../_shared/util.ts'
import { deliver } from '../_shared/deliver.ts'
import type { Message } from '../_shared/deliver.ts'

const day = (iso: string) => iso.split('-').reverse().join('.')
const short = (s: string) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > 180 ? `${t.slice(0, 180)} …` : t }

/** Ohne Verein: alle, die es eingeschaltet haben (für den gemeinsamen Hilfebereich) */
async function recipients(flag: string, clubId: string | null) {
  const all: string[] = []
  for (let from = 0; ; from += 1000) {
    const page = check(await db.from('profiles').select('id').eq('status', 'active').eq(flag, true).order('id').range(from, from + 999))!
    all.push(...page.map((p: { id: string }) => p.id))
    if (page.length < 1000) break
  }
  if (!clubId) return all
  const club = new Set<string>()
  for (let from = 0; ; from += 1000) {
    const page = check(await db.from('user_roles').select('user_id').eq('club_id', clubId).order('user_id').range(from, from + 999))!
    page.forEach((r: { user_id: string }) => club.add(r.user_id))
    if (page.length < 1000) break
  }
  return all.filter((id) => club.has(id))
}

/** Admins des Vereins; hat er keine, oder geht es um keinen Verein, die Global Admins */
async function admins(clubId: string | null): Promise<string[]> {
  const base = db.from('user_roles').select('user_id')
  const ids = check(await (clubId ? base.eq('role', 'admin').eq('club_id', clubId) : base.eq('role', 'global_admin')))!.map((r: { user_id: string }) => r.user_id)
  const active = check(await db.from('profiles').select('id').eq('status', 'active').in('id', ids))!.map((p: { id: string }) => p.id)
  return active.length || !clubId ? active : admins(null)
}
const clubName = async (id: string) => check(await db.from('clubs').select('name').eq('id', id).single())!.name
const nameOf = async (id: string) => {
  const p = check(await db.from('profiles').select('full_name, email').eq('id', id).single())!
  return p.full_name || p.email
}

const LEVELS: Record<string, string> = { pay: 'Imker', pay2: 'Imker Plus', unlimited: 'Unlimited' }
const TABLES: Record<string, string> = { news: 'news', event: 'events', feed_order: 'feed_orders', answer: 'answers', access_request: 'access_requests', question: 'questions', link_suggested: 'club_links', swarm: 'swarm_reports' }

serve(async ({ type, id, kind }, caller) => {
  if (type === 'access_granted') {
    if (typeof id !== 'string') throw new Fail('BAD_REQUEST')
    const { role, club_id } = check(await db.from('user_roles').select('role, club_id').eq('user_id', id).single())!
    if (!adminOf(caller, club_id)) throw new Fail('42501', 403)
    if (kind === 'club' && club_id) {
      await deliver([id], { title: `Willkommen im Verein ${await clubName(club_id)}`, body: 'Termine, Bestellungen und Nachrichten sind jetzt für dich freigeschaltet.', path: '/' }, club_id)
    } else if (kind === role && (role === 'pay' || role === 'pay2')) {
      await deliver([id], { title: `Stufe ${LEVELS[role]} ist freigeschaltet`, body: `Du kannst jetzt bis zu ${role === 'pay' ? 30 : 65} Völker verwalten.`, path: '/voelker' }, null)
    } else if (kind === role && role === 'unlimited') {
      await deliver([id], { title: 'Stufe Unlimited ist freigeschaltet', body: 'Du kannst jetzt unbegrenzt viele Völker verwalten.', path: '/voelker' }, null)
    } else return { sent: 0 }
    return { sent: 1 }
  }
  if (type === 'share_invite' || type === 'share_accepted') {
    const s = check(await db.from('colony_shares').select('*').eq('id', id).maybeSingle())
    if (!s || caller.id !== (type === 'share_invite' ? s.owner_id : s.partner_id)) throw new Fail('42501', 403)
    const first = check(await db.from('colony_shares').update({ notified_at: new Date().toISOString() }).eq('id', id).is('notified_at', null).select('id'))!
    if (first.length && type === 'share_accepted') {
      await deliver([s.owner_id], { title: 'Verbindung bestätigt', body: `${await nameOf(s.partner_id)} arbeitet jetzt an deinen Völkern mit.`, path: '/profil/einstellungen' }, null)
    } else if (first.length && !s.partner_id) {
      const person = check(await db.from('profiles').select('id').eq('email', s.partner_email).eq('status', 'active').maybeSingle())
      if (person) await deliver([person.id], { title: 'Einladung zur Mitarbeit', body: `${await nameOf(s.owner_id)} lädt dich ein, Stockkarten mit auszufüllen.`, path: '/profil/einstellungen' }, null)
    }
    return { ok: true } // immer gleich, damit niemand herausfindet, welche Adressen ein Konto haben
  }
  if (type === 'swarm_taken') {
    const s = check(await db.from('swarm_reports').select('location, reporter_id, taken_by, taken_name, club_id').eq('id', id).single())!
    if (s.taken_by !== caller.id) throw new Fail('42501', 403)
    if (!s.reporter_id || s.reporter_id === caller.id) return { sent: 0 }
    const first = check(await db.from('swarm_reports').update({ taken_notified_at: new Date().toISOString() }).eq('id', id).is('taken_notified_at', null).select('id'))!
    if (!first.length) return { sent: 0 }
    await deliver([s.reporter_id], { title: 'Dein Schwarm wird abgeholt', body: `${s.taken_name || 'Ein Mitglied'} kümmert sich: ${short(s.location)}`, path: '/verein/schwarm' }, s.club_id)
    return { sent: 1 }
  }
  if (type === 'link_approved') {
    const link = check(await db.from('club_links').select('title, status, suggested_by, club_id').eq('id', id).single())!
    if (!adminOf(caller, link.club_id)) throw new Fail('42501', 403)
    if (link.status !== 'approved' || !link.suggested_by || link.suggested_by === caller.id) return { sent: 0 }
    await deliver([link.suggested_by], { title: 'Dein Link ist freigegeben', body: `„${link.title}“ steht jetzt in der Linksammlung.`, path: '/verein/links' }, link.club_id)
    return { sent: 1 }
  }
  if (type === 'glossary_draft' || type === 'glossary_decided') {
    if (typeof id !== 'string') throw new Fail('BAD_REQUEST')
    const d = check(await db.from('glossary_drafts').select('title, status, author_id, entry_id, review_note').eq('id', id).maybeSingle())
    const asks = type === 'glossary_draft'
    // Zuständig sind die Admins im Verein der schreibenden Person; hat er keine oder gibt es keinen Verein, die Global Admins
    const club = d && check(await db.from('user_roles').select('club_id').eq('user_id', d.author_id).single())!.club_id
    if (!d || (asks ? d.author_id !== caller.id : !adminOf(caller, club))) throw new Fail('42501', 403)
    if (asks ? d.status !== 'pending' : d.status === 'pending' || d.author_id === caller.id) return { sent: 0 }
    const first = check(await db.from('glossary_drafts').update({ notified_at: new Date().toISOString() }).eq('id', id).is('notified_at', null).select('id'))!
    if (!first.length) return { sent: 0 }
    const to = asks ? (await admins(club)).filter((x) => x !== caller.id) : [d.author_id]
    if (!to.length) return { sent: 0 }
    await deliver(to, asks ? { title: 'Glossar: Beitrag prüfen', body: `${await nameOf(d.author_id)}: ${short(d.title)}`, path: `/hilfe/entwurf/${id}` }
      : d.status === 'approved' ? { title: 'Dein Glossarbeitrag ist freigegeben', body: `„${d.title}“ steht jetzt im Glossar.`, path: `/hilfe/glossar/${d.entry_id}` }
        : { title: 'Glossar: Bitte überarbeiten', body: short(`„${d.title}“ wurde noch nicht freigegeben. ${d.review_note ?? ''}`), path: `/hilfe/entwurf/${id}` }, null)
    return { sent: to.length }
  }
  if (type === 'ad_report') {
    if (typeof id !== 'string') throw new Fail('BAD_REQUEST')
    const first = check(await db.from('ad_reports').update({ notified_at: new Date().toISOString() }).eq('ad_id', id).eq('reporter_id', caller.id).is('notified_at', null).select('reason'))!
    if (!first.length) return { sent: 0 }
    const ad = check(await db.from('ads').select('title, owner_id, scope').eq('id', id).single())!
    const club = check(await db.from('user_roles').select('club_id').eq('user_id', ad.owner_id).single())!.club_id
    // Zuständig sind die Admins im Verein der anbietenden Person. Betrifft es den einzigen Admin selbst, geht es an die Global Admins.
    const others = (list: string[]) => list.filter((x) => x !== caller.id && x !== ad.owner_id)
    let to = others(await admins(club))
    if (!to.length) to = others(await admins(null))
    if (!to.length) return { sent: 0 }
    await deliver(to, { title: 'Anzeige gemeldet', body: short(`${ad.title}: ${first[0].reason}`), path: `/hilfe/anzeige/${id}` }, ad.scope === 'club' ? club : null)
    return { sent: to.length }
  }
  const table = TABLES[type]
  if (!table || typeof id !== 'string') throw new Fail('BAD_REQUEST')
  const row = check(await db.from(table).select('*').eq('id', id).maybeSingle()) as Record<string, any> | null
  if (!row) throw new Fail('PGRST116', 404)
  const allowed = type === 'answer' || type === 'question' ? row.author_id === caller.id : type === 'access_request' ? row.user_id === caller.id
    : type === 'swarm' ? row.reporter_id === caller.id && (caller.role === 'global_admin' || caller.club === row.club_id)
    : type === 'link_suggested' ? row.suggested_by === caller.id && row.status === 'pending' : adminOf(caller, row.club_id)
  if (!allowed) throw new Fail('42501', 403)

  let to: string[]
  let message: Message
  if (type === 'answer') {
    const question = check(await db.from('questions').select('id, title, author_id').eq('id', row.question_id).single())!
    if (!question.author_id) return { sent: 0 }
    const asker = check(await db.from('profiles').select('notify_answers, status').eq('id', question.author_id).single())!
    to = asker.notify_answers && asker.status === 'active' ? [question.author_id] : []
    message = { title: `Neue Antwort: ${question.title}`, body: short(row.body), path: `/hilfe/frage/${question.id}` }
  } else if (type === 'access_request') {
    to = await admins(row.club_id)
    message = { title: 'Neue Anfrage', body: `${await nameOf(row.user_id)} möchte ${row.kind === 'club' ? `Zugang zu ${await clubName(row.club_id)}` : `die Stufe ${LEVELS[row.kind]}`}.`, path: '/verwaltung' }
  } else if (type === 'swarm') {
    to = await recipients('notify_swarms', row.club_id)
    message = { title: 'Schwarm gemeldet', body: `${short(row.location)}. Ansprechperson: ${row.contact_name}, Telefon ${row.phone}`, path: '/verein/schwarm' }
  } else if (type === 'link_suggested') {
    to = await admins(row.club_id)
    message = { title: 'Neuer Linkvorschlag', body: `${await nameOf(row.suggested_by)} schlägt „${row.title}“ vor.`, path: '/verein/links' }
  } else if (type === 'question') {
    to = await recipients('notify_questions', null)
    message = { title: `Neue Frage: ${row.title}`, body: short(row.body), path: `/hilfe/frage/${row.id}` }
  } else if (type === 'news') {
    if (row.valid_until && row.valid_until < new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date())) return { sent: 0 }
    to = await recipients('notify_news', row.club_id)
    message = row.poll ? { title: `Abstimmung: ${row.title}`, body: short(row.body), path: `/nachricht/${row.id}` } : { title: row.title, body: short(row.body), path: '/' }
  } else if (type === 'event') {
    to = await recipients('notify_events', row.club_id)
    const when = day(row.event_date) + (row.event_time ? `, ${row.event_time.slice(0, 5)} Uhr` : '')
    message = { title: `Neuer Termin: ${row.title}`, body: [when, row.location].filter(Boolean).join(', '), path: '/verein' }
  } else {
    to = await recipients('notify_feed_orders', row.club_id)
    const until = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' }).format(new Date(row.deadline))
    message = { title: `Sammelbestellung: ${row.title}`, body: `Bestellen bis ${until} Uhr`, path: `/verein/bestellung/${row.id}` }
  }
  to = to.filter((x) => x !== caller.id) // wer schreibt, weiß es schon
  if (!to.length) return { sent: 0 }

  // Jeder Beitrag wird höchstens einmal gemeldet, auch bei doppeltem Tippen.
  const claimed = check(await db.from(table).update({ notified_at: new Date().toISOString() }).eq('id', id).is('notified_at', null).select('id'))!
  if (!claimed.length) return { sent: 0 }
  await deliver(to, message, ['news', 'event', 'feed_order', 'link_suggested', 'swarm'].includes(type) ? row.club_id : null, type === 'swarm')
  return { sent: to.length }
})
