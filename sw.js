// Offline support: cache the app shell, serve cache-first, refresh in background.
const CACHE = "gym-picker-v17";
// 3D models and the three.js library are big and rarely change: kept in their own cache across app updates
const CACHE_3D = "gym-picker-3d-v1";
const is3d = (url) => /\/(3d|vendor)\//.test(new URL(url).pathname);
const ASSETS = ["./", "index.html", "style.css", "app.js", "exercises.js", "animations.js", "config.js", "drive-sync.js", "manifest.webmanifest",
  "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== CACHE_3D).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  // only handle this app's own files; Google sign-in and Drive requests go straight to the network
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((cached) => {
    const fresh = fetch(e.request).then((res) => {
      if (res.ok && new URL(e.request.url).origin === location.origin) {
        const copy = res.clone(); caches.open(is3d(e.request.url) ? CACHE_3D : CACHE).then((c) => c.put(e.request, copy));
      }
      return res;
    }).catch(() => cached);
    return cached || fresh;
  }));
});

// tapping the "rest over" notification brings the app back
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    const win = list.find((c) => "focus" in c);
    return win ? win.focus() : self.clients.openWindow("./");
  }));
});
