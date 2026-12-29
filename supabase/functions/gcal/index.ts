// Google Calendar for the planner. The Google secret and each person's key stay here and never reach the browser.
import { createClient } from "npm:@supabase/supabase-js@2.119.0";
import { build, shape } from "./google.ts";

const APP = Deno.env.get("PLANNER_URL") || "https://badlvnds.github.io/planning/";
const ORIGIN = new URL(APP).origin;
const CORS = { "Access-Control-Allow-Origin": ORIGIN, "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", Vary: "Origin" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const SCOPES = "https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.calendarlist.readonly";
const ID = Deno.env.get("GOOGLE_CLIENT_ID") || "", SECRET = Deno.env.get("GOOGLE_CLIENT_SECRET") || "";

const token = async (p: Record<string, string>) => {
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: ID, client_secret: SECRET, ...p }) });
  return { ok: r.ok, status: r.status, d: await r.json().catch(() => ({})) };
};
const fresh = new Map<string, { t: string; until: number }>();   // access tokens, while this instance lives

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const { data: u } = await admin.auth.getUser((req.headers.get("Authorization") || "").replace(/^Bearer /, ""));
    const me = u?.user?.id;
    if (!me) return json({ error: "signed_out" }, 401);
    if (!ID || !SECRET) return json({ error: "not_set_up" });
    const b = await req.json();

    if (b.action === "start") {
      if (!/^[\w-]{16,100}$/.test(b.state || "")) return json({ error: "bad_state" }, 400);
      return json({ url: "https://accounts.google.com/o/oauth2/v2/auth?" + new URLSearchParams({ client_id: ID, redirect_uri: APP, response_type: "code", scope: SCOPES, access_type: "offline", prompt: "consent", state: b.state }) });
    }
    if (b.action === "finish") {
      const r = await token({ grant_type: "authorization_code", code: String(b.code || ""), redirect_uri: APP });
      if (!r.ok || !r.d.refresh_token) return json({ error: "google_refused" });
      if (!String(r.d.scope).includes("calendar.events")) return json({ error: "no_calendar" });
      const { error } = await admin.from("planner_google").upsert({ user_id: me, refresh_token: r.d.refresh_token });
      if (error) throw error;
      fresh.delete(me);
      return json({ ok: true });
    }
    const { data: row, error } = await admin.from("planner_google").select("refresh_token").eq("user_id", me).maybeSingle();
    if (error) throw error;
    if (b.action === "disconnect") {
      if (row) await fetch("https://oauth2.googleapis.com/revoke", { method: "POST", body: new URLSearchParams({ token: row.refresh_token }) }).catch(() => {});
      await admin.from("planner_google").delete().eq("user_id", me);
      fresh.delete(me);
      return json({ ok: true });
    }
    if (b.action !== "call") return json({ error: "bad_action" }, 400);
    if (!row) return json({ error: "server_not_connected" });

    const { method, url, body } = build(String(b.tool), b.input || {});
    let a = fresh.get(me);
    if (!a || a.until < Date.now()) {
      const r = await token({ grant_type: "refresh_token", refresh_token: row.refresh_token });
      if (!r.ok) return json({ error: r.d.error === "invalid_grant" ? "needs_reauth" : "upstream_error" });
      a = { t: r.d.access_token, until: Date.now() + (r.d.expires_in - 120) * 1000 };
      fresh.set(me, a);
    }
    const g = await fetch(url, { method, headers: { Authorization: "Bearer " + a.t, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
    if (g.status === 401) { fresh.delete(me); return json({ error: "needs_reauth" }); }
    if (!g.ok && !(b.tool === "delete_event" && [404, 410].includes(g.status))) { console.error("google", g.status, b.tool); return json({ error: "tool_error" }); }
    return json({ payload: shape(String(b.tool), g.ok && g.status !== 204 ? await g.json() : {}) });
  } catch (e) {
    console.error(e instanceof Error ? e.message : "error");
    return json({ error: "upstream_error" }, 500);
  }
});
