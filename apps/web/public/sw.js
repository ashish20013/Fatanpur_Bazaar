/*
 * v2 P15 (C258) — shows notifications in the browser while no page of the site is open. It does nothing else: no pages or
 * answers are kept, so nobody ever sees an old price because of it.
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let m = {};
  try {
    m = e.data ? e.data.json() : {};
  } catch {
    return; // not ours
  }
  e.waitUntil(
    self.registration.showNotification(String(m.title || 'फतनपुर बाज़ार'), {
      body: String(m.body || ''),
      icon: '/icons/icon-192.webp',
      badge: '/icons/icon-192.webp',
      // one entry per order / call; a new word about it makes itself heard again
      ...(m.tag ? { tag: String(m.tag), renotify: true } : {}),
      requireInteraction: Boolean(m.loud),
      vibrate: m.loud ? [800, 400, 800, 400, 800, 400, 800] : [200],
      data: { url: typeof m.url === 'string' && m.url.startsWith('/') && !m.url.startsWith('//') ? m.url : '/' },
    }),
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/';
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((open) => {
      // a call is answered on whatever page is open; anything else has a page of its own
      if (open[0]) return url === '/' ? open[0].focus() : open[0].navigate(url).then((c) => (c || open[0]).focus()).catch(() => self.clients.openWindow(url));
      return self.clients.openWindow(url);
    }),
  );
});
