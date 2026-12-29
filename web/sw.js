// The planner opens offline; saved items always come from Supabase, and the page keeps its own last copy.
const V = "planner-v1", SHELL = ["./", "index.html", "app.js", "manifest.webmanifest", "vendor/supabase-2.119.0.js", "icons/icon-192.png", "icons/apple-touch-icon.png"];
self.addEventListener("install", e => e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("planner-") && k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url); if (e.request.method !== "GET") return;
  const put = r => { if (r.ok) { const c = r.clone(); caches.open(V).then(x => x.put(u.origin === location.origin ? u.origin + u.pathname : e.request, c)) } return r };
  if (u.origin === location.origin) e.respondWith(fetch(e.request).then(put).catch(() => caches.match(u.origin + u.pathname).then(r => r || caches.match("index.html"))));
  else if (/^fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)) e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).then(put)));
});
