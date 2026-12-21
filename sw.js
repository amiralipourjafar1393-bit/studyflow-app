const CACHE_NAME = "studyflow-public-v30";
const CORE_ASSETS = [
  "./",
  "./index.html",
  "./ai-config.js",
  "./manifest.webmanifest",
  "./icon.svg",
  "./icon-192.png",
  "./icon-512.png"
];
self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(CORE_ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith("studyflow-public-") && key !== CACHE_NAME).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    event.respondWith(fetch(request,{cache:"no-store"}).then(response => {
      const copy = response.clone();
      caches.open(CACHE_NAME).then(cache => cache.put("./index.html", copy));
      return response;
    }).catch(() => caches.match(request).then(hit => hit || caches.match("./index.html"))));
    return;
  }
  event.respondWith(caches.match(request).then(hit => hit || fetch(request).then(response => {
    if (response.ok) {
      const copy = response.clone();
      caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
    }
    return response;
  })));
});

self.addEventListener("push", event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch {
    try { data = { body: event.data ? event.data.text() : "" }; } catch {}
  }
  const title = typeof data.title === "string" && data.title ? data.title : "یادآوری درس‌یار";
  const body = typeof data.body === "string" && data.body ? data.body : "برای برنامه درسی‌ات آماده شو.";
  const target = typeof data.url === "string" ? data.url : "./index.html";
  const tag = typeof data.tag === "string" ? data.tag : "studyflow-notification";
  event.waitUntil(self.registration.showNotification(title, {
    body,
    icon: "./icon-192.png",
    badge: "./icon-192.png",
    tag,
    renotify: false,
    data: { url: target }
  }));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const rawTarget = event.notification.data && event.notification.data.url
    ? event.notification.data.url : "./index.html";
  let target;
  try {
    target = new URL(rawTarget, self.location.origin);
    if (target.origin !== self.location.origin) target = new URL("./index.html", self.location.origin);
  } catch {
    target = new URL("./index.html", self.location.origin);
  }
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(list => {
    const existing = list.find(client => {
      try { return new URL(client.url).origin === self.location.origin; } catch { return false; }
    });
    if (existing) {
      return existing.focus().then(() => {
        if (typeof existing.navigate === "function") return existing.navigate(target.href);
        return existing;
      });
    }
    return self.clients.openWindow(target.href);
  }));
});
