// Offline copy of Teaming Map: network first (so a new version shows at once), the last good copy when offline.
// Caches only this site's own files and the two Google Fonts hosts; never anything else.
const CACHE = "teaming-map-v20261218a";
const CORE = ["./", "./index.html", "./style.css", "./app.js", "./research-ui.js", "./research.js", "./graph.js", "./graphview.js", "./details.js",
  "./firmpanel.js", "./vendor/relate-wasm/relate.js", "./vendor/relate-wasm/relate_bg.wasm", "./data/market.json", "./data/slice.json",
  "./img/favicon.svg", "./img/justgreen-mark.svg"];
const FONTS = ["https://fonts.googleapis.com", "https://fonts.gstatic.com"];

self.addEventListener("install", (ev) => {
  ev.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (ev) => {
  ev.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && k.startsWith("teaming-map-")).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", (ev) => {
  const req = ev.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const own = url.origin === self.location.origin;
  if (!own && !FONTS.includes(url.origin)) return;
  ev.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(req);
      if (res.ok || res.type === "opaque") cache.put(req, res.clone());
      return res;
    } catch (err) {
      const hit = (await cache.match(req, { ignoreSearch: own })) || (own && req.mode === "navigate" ? await cache.match("./index.html") : null);
      if (hit) return hit;
      throw err;
    }
  })());
});
