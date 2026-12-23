// Automatisch erzeugt aus supabase/functions/reminders. Name der Funktion in Supabase: reminders

// supabase/functions/_shared/util.ts
import { createClient } from "npm:@supabase/supabase-js@2";
var secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default;
var db = createClient(Deno.env.get("SUPABASE_URL"), secret, {
  auth: { persistSession: false, autoRefreshToken: false }
});
var APP_URL = (Deno.env.get("APP_URL") ?? "").replace(/\/$/, "");
function check({ data, error }) {
  if (error) throw error;
  return data;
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

// supabase/functions/reminders/index.ts
async function remindEvents(today) {
  const next = /* @__PURE__ */ new Date(`${today}T12:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  const events = check(await db.from("events").update({ reminded_at: (/* @__PURE__ */ new Date()).toISOString() }).eq("event_date", next.toISOString().slice(0, 10)).is("reminded_at", null).select("id, title, event_time, location, club_id"));
  for (const e of events) {
    try {
      const members = check(await db.from("user_roles").select("user_id").eq("club_id", e.club_id));
      if (!members.length) continue;
      const wants = check(await db.from("profiles").select("id").eq("status", "active").eq("notify_events", true).in("id", members.map((m) => m.user_id)));
      const answers = check(await db.from("event_rsvps").select("user_id, status").eq("event_id", e.id));
      const said = new Map(answers.map((a) => [a.user_id, a.status]));
      const details = [e.event_time && `${e.event_time.slice(0, 5)} Uhr`, e.location].filter(Boolean).join(", ");
      const send = (to, body) => to.length ? deliver(to, { title: `Morgen: ${e.title}`.slice(0, 200), body: body.slice(0, 180), path: "/verein" }, e.club_id) : void 0;
      await send(wants.filter((p) => said.get(p.id) === "attending").map((p) => p.id), details || "Du hast zugesagt.");
      await send(wants.filter((p) => !said.has(p.id)).map((p) => p.id), [details, "Kommst du? Sag kurz zu oder ab."].filter(Boolean).join(". "));
    } catch (x) {
      console.error(x);
      await db.from("events").update({ reminded_at: null }).eq("id", e.id);
    }
  }
}
async function watch(ok, note) {
  try {
    const problems = check(await db.rpc("system_check", { _ok: ok, _note: note }));
    if (!problems.length) return;
    const admins = check(await db.from("user_roles").select("user_id").eq("role", "global_admin"));
    await deliver(admins.map((a) => a.user_id), { title: "Bitte die App prüfen", body: problems.join(" ").slice(0, 180), path: "/verwaltung/zustand" }, null);
  } catch (e) {
    console.error(e);
  }
}
Deno.serve(async (req) => {
  const secret2 = Deno.env.get("CRON_SECRET") ?? "";
  if (secret2.length < 16 || req.headers.get("x-cron-secret") !== secret2) return new Response("Kein Zugriff", { status: 401 });
  try {
    const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(/* @__PURE__ */ new Date());
    const due = check(await db.from("reminders").update({ notified_at: (/* @__PURE__ */ new Date()).toISOString() }).lte("due_on", today).is("done_at", null).is("notified_at", null).select("id, owner_id, title"));
    const byOwner = /* @__PURE__ */ new Map();
    due.forEach((r) => byOwner.set(r.owner_id, [...byOwner.get(r.owner_id) ?? [], r.title]));
    let sent = 0;
    for (const [owner, titles] of byOwner) {
      try {
        const p = check(await db.from("profiles").select("status").eq("id", owner).single());
        if (p.status !== "active") continue;
        await deliver([owner], {
          title: titles.length === 1 ? "Erinnerung" : `${titles.length} Erinnerungen`,
          body: titles.join(", ").slice(0, 180),
          path: "/erinnerungen"
        }, null);
        sent++;
      } catch (e) {
        console.error(e);
        await db.from("reminders").update({ notified_at: null }).in("id", due.filter((r) => r.owner_id === owner).map((r) => r.id));
      }
    }
    await remindEvents(today);
    await watch(true, `${sent} Mitglieder erinnert`);
    return Response.json({ sent });
  } catch (e) {
    console.error(e);
    await watch(false, "Fehler beim Versand");
    return new Response("Fehler", { status: 500 });
  }
});
