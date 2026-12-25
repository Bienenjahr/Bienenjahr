// Automatisch erzeugt aus supabase/functions/admin-members. Name der Funktion in Supabase: admin-members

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
var isAdmin = (role) => role === "admin" || role === "global_admin";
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

// supabase/functions/admin-members/index.ts
async function removeFiles(bucket, folder) {
  for (; ; ) {
    const files = check(await db.storage.from(bucket).list(folder, { limit: 100 }));
    if (!files?.length) return;
    check(await db.storage.from(bucket).remove(files.map((f) => `${folder}/${f.name}`)));
  }
}
async function removeDraftPhotos(folder) {
  const names = [];
  for (let offset = 0; ; offset += 100) {
    const files = check(await db.storage.from("glossary").list(folder, { limit: 100, offset }));
    names.push(...(files ?? []).map((f) => `${folder}/${f.name}`));
    if ((files?.length ?? 0) < 100) break;
  }
  const unused = [];
  for (const path of names) if (!check(await db.from("glossary_entries").select("id").contains("blocks", JSON.stringify([{ path }])).limit(1)).length) unused.push(path);
  for (let i = 0; i < unused.length; i += 100) check(await db.storage.from("glossary").remove(unused.slice(i, i + 100)));
}
async function removeAccount(id, retry) {
  check(await db.from("profiles").update({ status: "blocked" }).eq("id", id).select().single());
  try {
    await removeFiles("avatars", id);
    await removeFiles("hive-photos", id);
    await removeFiles("ads", id);
    await removeDraftPhotos(id);
    check(await db.auth.admin.deleteUser(id));
  } catch (e) {
    if (retry) await db.from("profiles").update({ status: "active" }).eq("id", id);
    throw e;
  }
}
serve(async (body, caller) => {
  if (body.action === "delete_self") {
    const { user } = check(await db.auth.admin.getUserById(caller.id));
    if (!(Date.now() - Date.parse(user?.last_sign_in_at ?? "") < 5 * 6e4)) throw new Fail("LOGIN_AGAIN", 403);
    if (caller.role === "admin") {
      const others = check(await db.from("user_roles").select("user_id").eq("role", "admin").eq("club_id", caller.club)).map((r) => r.user_id).filter((x) => x !== caller.id);
      if (!check(await db.from("profiles").select("id").eq("status", "active").in("id", others)).length) throw new Fail("LAST_ADMIN", 409);
    }
    await removeAccount(caller.id, true);
    return { ok: true };
  }
  if (!isAdmin(caller.role)) throw new Fail("42501", 403);
  if (body.action === "invite") {
    const { email, full_name, role } = body;
    if (typeof email !== "string" || !/^\S+@\S+\.\S+$/.test(email)) throw new Fail("email_address_invalid");
    if (!["standard", "pay", "pay2", "unlimited", "club", "admin", "global_admin"].includes(role)) throw new Fail("BAD_REQUEST");
    if (caller.role !== "global_admin" && role === "global_admin") throw new Fail("GLOBAL_ONLY", 403);
    if (caller.role !== "global_admin" && role !== "club" && role !== "admin") throw new Fail("42501", 403);
    const club_id = caller.role === "global_admin" ? body.club_id || null : caller.club;
    if ((role === "club" || role === "admin") && !club_id) throw new Fail("CLUB_REQUIRED");
    if (club_id && !check(await db.from("clubs").select("id").eq("id", club_id).maybeSingle())) throw new Fail("CLUB_REQUIRED");
    const { data, error } = await db.auth.admin.inviteUserByEmail(email, {
      redirectTo: `${APP_URL}/passwort-neu`,
      data: { full_name: String(full_name ?? "").slice(0, 120) }
    });
    if (error) throw new Fail(error.code ?? "INVITE_FAILED", 400);
    check(await db.from("user_roles").update({ role, club_id }).eq("user_id", data.user.id).select());
    return { ok: true };
  }
  const id = body.user_id;
  if (typeof id !== "string") throw new Fail("BAD_REQUEST");
  if (id === caller.id) throw new Fail("SELF", 409);
  const target = check(await db.from("user_roles").select("role, club_id").eq("user_id", id).single());
  if (target.role === "global_admin" && caller.role !== "global_admin") throw new Fail("GLOBAL_ONLY", 403);
  if (!adminOf(caller, target.club_id)) throw new Fail("42501", 403);
  if (body.action === "block" || body.action === "unblock") {
    const block = body.action === "block";
    check(await db.from("profiles").update({ status: block ? "blocked" : "active" }).eq("id", id).select().single());
    check(await db.auth.admin.updateUserById(id, { ban_duration: block ? "876000h" : "none" }));
    return { ok: true };
  }
  if (body.action === "delete") {
    await removeAccount(id, false);
    return { ok: true };
  }
  throw new Fail("BAD_REQUEST");
});
