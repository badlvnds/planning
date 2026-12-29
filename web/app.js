// Stands in for what Claude gave the planner: the saved items (Supabase) and Google Calendar (the gcal function).
{
const URL_ = "https://kgfwgnhrduxlzuhsygcn.supabase.co", KEY = "sb_publishable_9o4CWFB58F4vOD4-Hf3Iwg_8x-lR_6e";   // public by design: each person's rows are protected by the database
const APP = location.origin + location.pathname.replace(/index\.html$/, "");
const sb = supabase.createClient(URL_, KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: "planner-auth" } });
const el = i => document.getElementById(i), T = "planner_items";
const ls = { get: k => { try { return JSON.parse(localStorage.getItem(k)) } catch { return null } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch {} }, del: k => { try { localStorage.removeItem(k) } catch {} } };
let me = null, ready, signedIn = new Promise(r => ready = r);

/* Saved items */
const store = {}, subs = [], plain = x => x && typeof x === "object" && !Array.isArray(x);
const merge = (a, b) => { const o = { ...a }; for (const k in b) o[k] = plain(b[k]) && plain(o[k]) ? merge(o[k], b[k]) : b[k]; return o };
const fail = e => { throw { code: "unavailable", message: e?.message || "" } };
const emit = (c, fromCache) => subs.filter(s => s.c === c).forEach(s => s.f({ docs: [...(store[c] || new Map())].map(([id, d]) => ({ id, exists: true, data: () => d })), metadata: { fromCache, hasPendingWrites: false } }));
const keep = c => ls.set("planner-" + c + "-" + me.id, [...store[c]]);
async function pull(c) {
  const m = new Map();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from(T).select("id,data").eq("coll", c).order("id").range(from, from + 999);
    if (error) return fail(error);
    data.forEach(r => m.set(r.id, r.data)); if (data.length < 1000) break;
  }
  store[c] = m; keep(c); emit(c, false);
}
const doc = (c, id) => {
  const write = async next => {
    const had = store[c]?.get(id);
    (store[c] ??= new Map()).set(id, next(had || {})); emit(c, false);
    try {
      // Merge into what the server has now, so that a phone and a computer do not undo each other
      const { data, error } = await sb.from(T).select("data").eq("coll", c).eq("id", id).maybeSingle(); if (error) fail(error);
      const d = next(data?.data || {}), r = await sb.from(T).upsert({ user_id: me.id, coll: c, id, data: d, updated_at: new Date().toISOString() }); if (r.error) fail(r.error);
      store[c].set(id, d); keep(c);
    } catch (e) { had ? store[c].set(id, had) : store[c].delete(id); emit(c, false); fail(e) }
  };
  return { set: d => write(() => d), update: d => write(o => merge(o, d)),
    delete: async () => { const had = store[c].get(id); store[c].delete(id); emit(c, false); const { error } = await sb.from(T).delete().eq("coll", c).eq("id", id); if (error) { if (had) store[c].set(id, had); emit(c, false); fail(error) } keep(c) } };
};
const collection = c => { const q = { doc: id => doc(c, id), orderBy: () => q, limit: () => q, onSnapshot: f => {
  subs.push({ c, f });
  const old = ls.get("planner-" + c + "-" + me.id); if (old && !store[c]) { store[c] = new Map(old); emit(c, true) }
  const again = () => pull(c).catch(() => setTimeout(() => document.hidden || again(), 15000)); again();
  let t; const soon = () => { clearTimeout(t); t = setTimeout(() => pull(c).catch(() => {}), 400) };
  sb.channel("planner-" + c).on("postgres_changes", { event: "*", schema: "public", table: T, filter: "user_id=eq." + me.id }, soon).subscribe();
  document.addEventListener("visibilitychange", () => document.hidden || soon()); addEventListener("online", soon);
} }; return q };

/* Google Calendar */
async function gcal(body) {
  const { data: { session } } = await if (/access_token=|error_code=/.test(location.hash)) { el("g-err").textContent = /error_code=/.test(location.hash) ? "That link has expired. Please sign in, or create the account again." : "Your email is confirmed. Please sign in."; history.replaceState(null, "", APP) }
sb.auth.getSession(); if (!session) throw { code: "server_not_connected" };
  let r; try { r = await fetch(URL_ + "/functions/v1/gcal", { method: "POST", headers: { Authorization: "Bearer " + session.access_token, apikey: KEY, "Content-Type": "application/json" }, body: JSON.stringify(body) }) } catch { throw { code: "server_unavailable" } }
  const d = await r.json().catch(() => ({ error: "upstream_error" })); if (d.error) throw { code: d.error }; return d;
}
const mcp = { callTool: (_, tool, input) => gcal({ action: "call", tool, input }) };
async function connect() {
  const state = crypto.randomUUID(); ls.set("planner-google", state);
  try { location.assign((await gcal({ action: "start", state })).url) } catch (e) { PLANNER.say(e.code === "not_set_up" ? "Google isn’t set up for this planner yet." : "Google can’t be reached right now.") }
}
async function finish() {   // back from Google
  const q = new URLSearchParams(location.search), state = q.get("state"); if (!state) return;
  const mine = ls.get("planner-google"); ls.del("planner-google"); history.replaceState(null, "", APP);
  if (state !== mine) return; if (!q.get("code")) return PLANNER.say("Google Calendar wasn’t connected.");
  try { await gcal({ action: "finish", code: q.get("code") }); PLANNER.say("Google Calendar is connected.") } catch (e) { PLANNER.say(e.code === "no_calendar" ? "Tick the calendar boxes on Google’s page, then try again." : "Google Calendar wasn’t connected. Please try again.") }
}

/* A copy in, a copy out */
async function restore(file) {
  let l; try { l = JSON.parse(await file.text()); l = (l.items || l).filter(x => x && typeof x.id === "string" && x.id.length <= 200 && plain(x.data)); if (!l.length) throw 0 } catch { return PLANNER.say("That file isn’t a planner copy.") }
  const { error } = await sb.from(T).upsert(l.map(x => ({ user_id: me.id, coll: "items", id: x.id, data: x.data, updated_at: new Date().toISOString() })));
  if (error) return PLANNER.say("That didn’t load. Please try again."); await pull("items"); PLANNER.say(l.length + " items loaded.");
}
function backup() {
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify({ items: [...store.items].map(([id, data]) => ({ id, data })) }, null, 1)], { type: "application/json" })); a.download = "planner-copy.json"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

window.PLANNER = { connect, restore, backup, email: () => me?.email || "", say: () => {},
  disconnect: () => gcal({ action: "disconnect" }).then(() => location.reload(), () => PLANNER.say("That didn’t work. Please try again.")),
  signOut: async () => { ["items", "tx"].forEach(c => ls.del("planner-" + c + "-" + me.id)); await sb.auth.signOut({ scope: "local" }); location.reload() } };
window.claude = { use: async n => { await signedIn; return n === "db" ? { collection } : n === "mcp" ? mcp : null } };

/* Sign-in */
async function enter(session) { me = session.user; document.documentElement.classList.remove("out"); ready(); await finish() }
el("gate").addEventListener("submit", async e => {
  e.preventDefault(); const up = e.submitter?.id === "g-up", email = el("g-mail").value.trim(), password = el("g-pass").value, msg = t => el("g-err").textContent = t;
  if (!email.includes("@")) return msg("Please enter your email."); if (password.length < 6) return msg("The password has at least 6 characters.");
  msg(""); e.submitter && (e.submitter.disabled = true);
  try { const { data, error } = up ? await sb.auth.signUp({ email, password, options: { emailRedirectTo: APP } }) : await sb.auth.signInWithPassword({ email, password });
    if (data?.session) { el("g-pass").value = ""; await enter(data.session) }
    else if (up && !error && data?.user) msg("Check your email and press the link there. Then sign in here.");
    else if (/not authorized/i.test(error?.message)) msg("Please use the email of your Supabase account.");
    else if (/not confirmed/i.test(error?.message)) msg("Please press the link in your email first, then sign in.");
    else if (/rate limit/i.test(error?.message)) msg("Too many emails were sent. Please try again in an hour.");
    else msg(/fetch|network/i.test(error?.message) ? "No connection. Please try again." : up ? "That didn’t work. If you already have an account, press Sign in." : "The email or password isn’t right.") }
  finally { e.submitter && (e.submitter.disabled = false) }
});
if (/access_token=|error_code=/.test(location.hash)) { el("g-err").textContent = /error_code=/.test(location.hash) ? "That link has expired. Please sign in, or create the account again." : "Your email is confirmed. Please sign in."; history.replaceState(null, "", APP) }
sb.auth.getSession().then(({ data: { session } }) => session ? enter(session) : document.documentElement.classList.add("out"), () => document.documentElement.classList.add("out"));
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
}
