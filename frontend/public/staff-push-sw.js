// Browser notifications for spa owners and front-desk staff (VAPID Web Push, encrypted end to end).
// The server sends { title, body, tag, url }; the page it opens is always inside the owner portal.
const FALLBACK_URL = '/owner/bookings';

function text(value, fallback, max) {
  return typeof value === 'string' && value.trim() ? value.slice(0, max) : fallback;
}

function portalUrl(value) {
  return typeof value === 'string' && /^\/owner\/[A-Za-z0-9/_-]*(\?[^#\s\\]*)?$/.test(value) ? value : FALLBACK_URL;
}

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('push', event => {
  let data = null;
  try { data = event.data ? event.data.json() : null; } catch { data = null; }
  // Browsers require every push to show something, so a message we cannot read still says where to look.
  const tag = text(data && data.tag, 'nirvana-booking-update', 64).replace(/[^A-Za-z0-9_-]/g, '');
  event.waitUntil(self.registration.showNotification(
    text(data && data.title, 'Nirvana booking update', 80), {
      body: text(data && data.body, 'Open the owner portal to see your latest bookings.', 240),
      tag,
      renotify: true,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      data: { url: portalUrl(data && data.url) }
    }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = portalUrl(event.notification.data && event.notification.data.url);
  const target = new URL(url, self.location.origin).href;
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(windows => {
    const open = windows.find(w => w.url === target && 'focus' in w);
    return open ? open.focus() : self.clients.openWindow(url);
  }));
});
