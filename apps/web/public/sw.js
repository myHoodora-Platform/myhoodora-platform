/*
 * myHoodora's service worker: browser notifications only (contract §60). It caches nothing and never
 * handles page requests, so the site works exactly as without it. A push carries
 * { title, body, image, data: { href, pushId } } (apps/api/src/communications/providers/web-push.adapter.ts).
 */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let push = {};
  try {
    push = event.data ? event.data.json() : {};
  } catch {
    push = { title: event.data ? event.data.text() : "" };
  }
  const data = push.data || {};
  event.waitUntil(
    self.registration.showNotification(push.title || "myHoodora", {
      body: push.body || "",
      icon: "/favicon/icon-192.png",
      image: push.image,
      data,
      // A newer push about the same thing replaces the older one instead of stacking.
      tag: data.subjectId || data.pushId || undefined,
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const path = typeof data.href === "string" && data.href.startsWith("/") ? data.href : "/notifications";
  const url = new URL(path, self.location.origin);
  // The page counts the tap (POST /push/opened) and takes this off the address.
  if (data.pushId) url.searchParams.set("pushOpened", data.pushId);
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      const open = windows.find((w) => new URL(w.url).origin === self.location.origin);
      if (open) return open.navigate(url.href).then((w) => (w || open).focus());
      return self.clients.openWindow(url.href);
    }),
  );
});
