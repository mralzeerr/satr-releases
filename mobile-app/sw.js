const VERSION = "satr-mobile-v3";
const SHELL = [
  "./", "./index.html", "./styles.css", "./app.js", "./runtime.js", "./storage.js", "./file-system.js", "./remote.js", "./voice.js",
  "./manifest.webmanifest", "./icons/icon-192.png", "./icons/icon-512.png", "../assets/logo.svg",
  "../node_modules/@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-arabic-400-normal.woff2",
  "../node_modules/@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-arabic-600-normal.woff2",
  "../node_modules/monaco-editor/min/vs/loader.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== VERSION).map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).then((response) => { const copy = response.clone(); caches.open(VERSION).then((cache) => cache.put("./index.html", copy)); return response; }).catch(() => caches.match("./index.html")));
    return;
  }
  event.respondWith(caches.match(request).then((cached) => {
    const fresh = fetch(request).then((response) => { if (response.ok) caches.open(VERSION).then((cache) => cache.put(request, response.clone())); return response; }).catch(() => cached);
    return cached || fresh;
  }));
});
