const CACHE = "nt-shell-v3";
const RUNTIME = "nt-runtime-v3";
const SHELL = [
  "./", "index.html", "css/styles.css", "manifest.webmanifest",
  "js/i18n.js", "js/util.js", "js/api.js", "js/news.js", "js/translate.js", "js/weather.js", "js/market.js", "js/app.js",
  "icons/icon.svg", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png",
  "data/news.json", "data/cars.json"
];
self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL.map(url => new Request(url, { cache: "reload" })))).then(() => self.skipWaiting()).catch(() => self.skipWaiting()));
});
self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE && key !== RUNTIME).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin === self.location.origin) {
    if (url.pathname.includes("/data/")) {
      event.respondWith(fetch(request).then(response => { const copy = response.clone(); caches.open(CACHE).then(cache => cache.put(request, copy)); return response; }).catch(() => caches.match(request)));
      return;
    }
    event.respondWith(caches.match(request).then(cached => cached || fetch(request).then(response => { if (response.ok) { const copy = response.clone(); caches.open(CACHE).then(cache => cache.put(request, copy)); } return response; }).catch(() => request.mode === "navigate" ? caches.match("index.html") : Response.error())));
    return;
  }
  if (request.destination === "image" && /flatfox\.ch$|autoscout24\.ch$|20min\.ch$|bild\.de$|blick\.ch$|telegrafi\.com$|botasot\.info$|gazetaexpress\.com$|googleusercontent\.com$/.test(url.hostname)) {
    event.respondWith(caches.open(RUNTIME).then(async cache => {
      const cached = await cache.match(request);
      if (cached) return cached;
      try {
        const response = await fetch(request);
        if (response.ok || response.type === "opaque") {
          cache.put(request, response.clone());
          const keys = await cache.keys();
          if (keys.length > 180) cache.delete(keys[0]);
        }
        return response;
      } catch (e) { return Response.error(); }
    }));
  }
});