// Automatisch erzeugt aus supabase/functions/notify. Name der Funktion in Supabase: notify

// supabase/functions/_shared/util.ts
import { createClient } from "npm:@supabase/supabase-js@2";
var secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default;
var db = createClient(Deno.env.get("SUPABASE_URL"), secret, {
  auth: { persistSession: false, autoRefreshToken: false }
});
var APP_URL = (Deno.env.get("APP_URL") ?? "").replace(/\/$/, "");
var cors = {
  "Access-Control-Allow-Origin": APP_URL || "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};
var Fail = class extends Error {
  constructor(code, status = 400) {
    super(code);
    this.status = status;
  }
  status;
};
function check({ data, error }) {
  if (error) throw error;
  return data;
}
var adminOf = (caller, club) => caller.role === "global_admin" || caller.role === "admin" && !!club && caller.club === club;
function serve(handler) {
  Deno.serve(async (req) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
    const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });
    try {
      const token = req.headers.get("Authorization")?.replace(/^Bearer /i, "");
      if (!token) throw new Fail("42501", 401);
      const { data: { user } } = await db.auth.getUser(token);
      if (!user) throw new Fail("42501", 401);
      const profile = check(await db.from("profiles").select("status").eq("id", user.id).single());
      if (profile.status !== "active") throw new Fail("42501", 403);
      const row = check(await db.from("user_roles").select("role, club_id").eq("user_id", user.id).single());
      return json(await handler(await req.json(), { id: user.id, role: row.role, club: row.club_id }));
    } catch (e) {
      if (e instanceof Fail) return json({ error: e.message }, e.status);
      console.error(e);
      const err = e;
      if (err.message?.includes("LAST_GLOBAL_ADMIN")) return json({ error: "LAST_GLOBAL_ADMIN" }, 409);
      if (err.message?.includes("LAST_ADMIN")) return json({ error: "LAST_ADMIN" }, 409);
      return json({ error: err.code ?? "UNKNOWN" }, 500);
    }
  });
}

// supabase/functions/_shared/push.ts
var utf8 = (s) => new TextEncoder().encode(s);
var b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
var unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
function join(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
var jwk = (pub, d) => ({
  kty: "EC",
  crv: "P-256",
  x: b64(pub.slice(1, 33)),
  y: b64(pub.slice(33, 65)),
  ...d ? { d } : {}
});
async function hkdf(salt, secret2, info, length) {
  const key = await crypto.subtle.importKey("raw", secret2, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8));
}
async function encrypt(text, target, fixed) {
  const ecdh = { name: "ECDH", namedCurve: "P-256" };
  const theirs = unb64(target.p256dh);
  const keys = fixed?.keys ?? await crypto.subtle.generateKey(ecdh, true, ["deriveBits"]);
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const ours = new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey));
  const theirKey = await crypto.subtle.importKey("raw", theirs, ecdh, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: theirKey }, keys.privateKey, 256));
  const ikm = await hkdf(unb64(target.auth), shared, join(utf8("WebPush: info\0"), theirs, ours), 32);
  const cek = await hkdf(salt, ikm, utf8("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, utf8("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, join(utf8(text), new Uint8Array([2]))));
  return join(salt, new Uint8Array([0, 0, 16, 0, 65]), ours, cipher);
}
async function vapidHeader(endpoint, publicKey, privateKey, subject) {
  const key = await crypto.subtle.importKey("jwk", jwk(unb64(publicKey), privateKey), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const claims = { aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1e3) + 12 * 3600, sub: subject };
  const head = `${b64(utf8('{"typ":"JWT","alg":"ES256"}'))}.${b64(utf8(JSON.stringify(claims)))}`;
  return `vapid t=${head}.${b64(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, utf8(head)))}, k=${publicKey}`;
}
async function pushAll(targets, message, urgent = false) {
  const pub = Deno.env.get("VAPID_PUBLIC_KEY");
  const priv = Deno.env.get("VAPID_PRIVATE_KEY");
  const subject = Deno.env.get("VAPID_SUBJECT");
  if (!pub || !priv || !subject) {
    console.warn("Push ist nicht eingerichtet: VAPID-Schlüssel fehlen.");
    return [];
  }
  const gone = [];
  for (let i = 0; i < targets.length; i += 50) {
    await Promise.all(targets.slice(i, i + 50).map(async (t) => {
      try {
        const res = await fetch(t.endpoint, {
          method: "POST",
          headers: {
            Authorization: await vapidHeader(t.endpoint, pub, priv, subject),
            "Content-Encoding": "aes128gcm",
            "Content-Type": "application/octet-stream",
            TTL: String(3 * 86400),
            Urgency: urgent ? "high" : "normal"
          },
          body: await encrypt(JSON.stringify(message), t),
          signal: AbortSignal.timeout(1e4)
        });
        if (res.status === 404 || res.status === 410) gone.push(t.endpoint);
        else if (!res.ok) console.error("Push", new URL(t.endpoint).host, res.status, await res.text());
      } catch (e) {
        console.error("Push", e);
      }
    }));
  }
  return gone;
}

// supabase/functions/_shared/deliver.ts
async function deliver(to, message, club_id, urgent = false) {
  for (let i = 0; i < to.length; i += 100) {
    const ids = to.slice(i, i + 100);
    check(await db.from("notifications").insert(ids.map((user_id) => ({ user_id, club_id, club_only: club_id !== null, ...message }))));
    const { data } = await db.from("push_subscriptions").select("endpoint, p256dh, auth").in("user_id", ids);
    const gone = await pushAll(data ?? [], message, urgent);
    if (gone.length) await db.from("push_subscriptions").delete().in("endpoint", gone);
  }
}

// supabase/functions/notify/index.ts
var day = (iso) => iso.split("-").reverse().join(".");
var short = (s) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > 180 ? `${t.slice(0, 180)} …` : t;
};
async function recipients(flag, clubId) {
  const all = [];
  for (let from = 0; ; from += 1e3) {
    const page = check(await db.from("profiles").select("id").eq("status", "active").eq(flag, true).order("id").range(from, from + 999));
    all.push(...page.map((p) => p.id));
    if (page.length < 1e3) break;
  }
  if (!clubId) return all;
  const club = /* @__PURE__ */ new Set();
  for (let from = 0; ; from += 1e3) {
    const page = check(await db.from("user_roles").select("user_id").eq("club_id", clubId).order("user_id").range(from, from + 999));
    page.forEach((r) => club.add(r.user_id));
    if (page.length < 1e3) break;
  }
  return all.filter((id) => club.has(id));
}
async function admins(clubId) {
  const base = db.from("user_roles").select("user_id");
  const ids = check(await (clubId ? base.eq("role", "admin").eq("club_id", clubId) : base.eq("role", "global_admin"))).map((r) => r.user_id);
  const active = check(await db.from("profiles").select("id").eq("status", "active").in("id", ids)).map((p) => p.id);
  return active.length || !clubId ? active : admins(null);
}
var clubName = async (id) => check(await db.from("clubs").select("name").eq("id", id).single()).name;
var nameOf = async (id) => {
  const p = check(await db.from("profiles").select("full_name, email").eq("id", id).single());
  return p.full_name || p.email;
};
var LEVELS = { pay: "Imker", pay2: "Imker Plus", unlimited: "Unlimited" };
var TABLES = { news: "news", event: "events", feed_order: "feed_orders", answer: "answers", access_request: "access_requests", question: "questions", link_suggested: "club_links", swarm: "swarm_reports" };
serve(async ({ type, id, kind }, caller) => {
  if (type === "access_granted") {
    if (typeof id !== "string") throw new Fail("BAD_REQUEST");
    const { role, club_id } = check(await db.from("user_roles").select("role, club_id").eq("user_id", id).single());
    if (!adminOf(caller, club_id)) throw new Fail("42501", 403);
    if (kind === "club" && club_id) {
      await deliver([id], { title: `Willkommen im Verein ${await clubName(club_id)}`, body: "Termine, Bestellungen und Nachrichten sind jetzt für dich freigeschaltet.", path: "/" }, club_id);
    } else if (kind === role && (role === "pay" || role === "pay2")) {
      await deliver([id], { title: `Stufe ${LEVELS[role]} ist freigeschaltet`, body: `Du kannst jetzt bis zu ${role === "pay" ? 30 : 65} Völker verwalten.`, path: "/voelker" }, null);
    } else if (kind === role && role === "unlimited") {
      await deliver([id], { title: "Stufe Unlimited ist freigeschaltet", body: "Du kannst jetzt unbegrenzt viele Völker verwalten.", path: "/voelker" }, null);
    } else return { sent: 0 };
    return { sent: 1 };
  }
  if (type === "share_invite" || type === "share_accepted") {
    const s = check(await db.from("colony_shares").select("*").eq("id", id).maybeSingle());
    if (!s || caller.id !== (type === "share_invite" ? s.owner_id : s.partner_id)) throw new Fail("42501", 403);
    const first = check(await db.from("colony_shares").update({ notified_at: (/* @__PURE__ */ new Date()).toISOString() }).eq("id", id).is("notified_at", null).select("id"));
    if (first.length && type === "share_accepted") {
      await deliver([s.owner_id], { title: "Verbindung bestätigt", body: `${await nameOf(s.partner_id)} arbeitet jetzt an deinen Völkern mit.`, path: "/profil/einstellungen" }, null);
    } else if (first.length && !s.partner_id) {
      const person = check(await db.from("profiles").select("id").eq("email", s.partner_email).eq("status", "active").maybeSingle());
      if (person) await deliver([person.id], { title: "Einladung zur Mitarbeit", body: `${await nameOf(s.owner_id)} lädt dich ein, Stockkarten mit auszufüllen.`, path: "/profil/einstellungen" }, null);
    }
    return { ok: true };
  }
  if (type === "swarm_taken") {
    const s = check(await db.from("swarm_reports").select("location, reporter_id, taken_by, taken_name, club_id").eq("id", id).single());
    if (s.taken_by !== caller.id) throw new Fail("42501", 403);
    if (!s.reporter_id || s.reporter_id === caller.id) return { sent: 0 };
    const first = check(await db.from("swarm_reports").update({ taken_notified_at: (/* @__PURE__ */ new Date()).toISOString() }).eq("id", id).is("taken_notified_at", null).select("id"));
    if (!first.length) return { sent: 0 };
    await deliver([s.reporter_id], { title: "Dein Schwarm wird abgeholt", body: `${s.taken_name || "Ein Mitglied"} kümmert sich: ${short(s.location)}`, path: "/verein/schwarm" }, s.club_id);
    return { sent: 1 };
  }
  if (type === "link_approved") {
    const link = check(await db.from("club_links").select("title, status, suggested_by, club_id").eq("id", id).single());
    if (!adminOf(caller, link.club_id)) throw new Fail("42501", 403);
    if (link.status !== "approved" || !link.suggested_by || link.suggested_by === caller.id) return { sent: 0 };
    await deliver([link.suggested_by], { title: "Dein Link ist freigegeben", body: `„${link.title}“ steht jetzt in der Linksammlung.`, path: "/verein/links" }, link.club_id);
    return { sent: 1 };
  }
  if (type === "glossary_draft" || type === "glossary_decided") {
    if (typeof id !== "string") throw new Fail("BAD_REQUEST");
    const d = check(await db.from("glossary_drafts").select("title, status, author_id, entry_id, review_note").eq("id", id).maybeSingle());
    const asks = type === "glossary_draft";
    const club = d && check(await db.from("user_roles").select("club_id").eq("user_id", d.author_id).single()).club_id;
    if (!d || (asks ? d.author_id !== caller.id : !adminOf(caller, club))) throw new Fail("42501", 403);
    if (asks ? d.status !== "pending" : d.status === "pending" || d.author_id === caller.id) return { sent: 0 };
    const first = check(await db.from("glossary_drafts").update({ notified_at: (/* @__PURE__ */ new Date()).toISOString() }).eq("id", id).is("notified_at", null).select("id"));
    if (!first.length) return { sent: 0 };
    const to2 = asks ? (await admins(club)).filter((x) => x !== caller.id) : [d.author_id];
    if (!to2.length) return { sent: 0 };
    await deliver(to2, asks ? { title: "Glossar: Beitrag prüfen", body: `${await nameOf(d.author_id)}: ${short(d.title)}`, path: `/hilfe/entwurf/${id}` } : d.status === "approved" ? { title: "Dein Glossarbeitrag ist freigegeben", body: `„${d.title}“ steht jetzt im Glossar.`, path: `/hilfe/glossar/${d.entry_id}` } : { title: "Glossar: Bitte überarbeiten", body: short(`„${d.title}“ wurde noch nicht freigegeben. ${d.review_note ?? ""}`), path: `/hilfe/entwurf/${id}` }, null);
    return { sent: to2.length };
  }
  if (type === "ad_report") {
    if (typeof id !== "string") throw new Fail("BAD_REQUEST");
    const first = check(await db.from("ad_reports").update({ notified_at: (/* @__PURE__ */ new Date()).toISOString() }).eq("ad_id", id).eq("reporter_id", caller.id).is("notified_at", null).select("reason"));
    if (!first.length) return { sent: 0 };
    const ad = check(await db.from("ads").select("title, owner_id, scope").eq("id", id).single());
    const club = check(await db.from("user_roles").select("club_id").eq("user_id", ad.owner_id).single()).club_id;
    const others = (list) => list.filter((x) => x !== caller.id && x !== ad.owner_id);
    let to2 = others(await admins(club));
    if (!to2.length) to2 = others(await admins(null));
    if (!to2.length) return { sent: 0 };
    await deliver(to2, { title: "Anzeige gemeldet", body: short(`${ad.title}: ${first[0].reason}`), path: `/hilfe/anzeige/${id}` }, ad.scope === "club" ? club : null);
    return { sent: to2.length };
  }
  const table = TABLES[type];
  if (!table || typeof id !== "string") throw new Fail("BAD_REQUEST");
  const row = check(await db.from(table).select("*").eq("id", id).maybeSingle());
  if (!row) throw new Fail("PGRST116", 404);
  const allowed = type === "answer" || type === "question" ? row.author_id === caller.id : type === "access_request" ? row.user_id === caller.id : type === "swarm" ? row.reporter_id === caller.id && (caller.role === "global_admin" || caller.club === row.club_id) : type === "link_suggested" ? row.suggested_by === caller.id && row.status === "pending" : adminOf(caller, row.club_id);
  if (!allowed) throw new Fail("42501", 403);
  let to;
  let message;
  if (type === "answer") {
    const question = check(await db.from("questions").select("id, title, author_id").eq("id", row.question_id).single());
    if (!question.author_id) return { sent: 0 };
    const asker = check(await db.from("profiles").select("notify_answers, status").eq("id", question.author_id).single());
    to = asker.notify_answers && asker.status === "active" ? [question.author_id] : [];
    message = { title: `Neue Antwort: ${question.title}`, body: short(row.body), path: `/hilfe/frage/${question.id}` };
  } else if (type === "access_request") {
    to = await admins(row.club_id);
    message = { title: "Neue Anfrage", body: `${await nameOf(row.user_id)} möchte ${row.kind === "club" ? `Zugang zu ${await clubName(row.club_id)}` : `die Stufe ${LEVELS[row.kind]}`}.`, path: "/verwaltung" };
  } else if (type === "swarm") {
    to = await recipients("notify_swarms", row.club_id);
    message = { title: "Schwarm gemeldet", body: `${short(row.location)}. Ansprechperson: ${row.contact_name}, Telefon ${row.phone}`, path: "/verein/schwarm" };
  } else if (type === "link_suggested") {
    to = await admins(row.club_id);
    message = { title: "Neuer Linkvorschlag", body: `${await nameOf(row.suggested_by)} schlägt „${row.title}“ vor.`, path: "/verein/links" };
  } else if (type === "question") {
    to = await recipients("notify_questions", null);
    message = { title: `Neue Frage: ${row.title}`, body: short(row.body), path: `/hilfe/frage/${row.id}` };
  } else if (type === "news") {
    if (row.valid_until && row.valid_until < new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(/* @__PURE__ */ new Date())) return { sent: 0 };
    to = await recipients("notify_news", row.club_id);
    message = row.poll ? { title: `Abstimmung: ${row.title}`, body: short(row.body), path: `/nachricht/${row.id}` } : { title: row.title, body: short(row.body), path: "/" };
  } else if (type === "event") {
    to = await recipients("notify_events", row.club_id);
    const when = day(row.event_date) + (row.event_time ? `, ${row.event_time.slice(0, 5)} Uhr` : "");
    message = { title: `Neuer Termin: ${row.title}`, body: [when, row.location].filter(Boolean).join(", "), path: "/verein" };
  } else {
    to = await recipients("notify_feed_orders", row.club_id);
    const until = new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" }).format(new Date(row.deadline));
    message = { title: `Sammelbestellung: ${row.title}`, body: `Bestellen bis ${until} Uhr`, path: `/verein/bestellung/${row.id}` };
  }
  to = to.filter((x) => x !== caller.id);
  if (!to.length) return { sent: 0 };
  const claimed = check(await db.from(table).update({ notified_at: (/* @__PURE__ */ new Date()).toISOString() }).eq("id", id).is("notified_at", null).select("id"));
  if (!claimed.length) return { sent: 0 };
  await deliver(to, message, ["news", "event", "feed_order", "link_suggested", "swarm"].includes(type) ? row.club_id : null, type === "swarm");
  return { sent: to.length };
});
