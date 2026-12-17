// بيخلي الصفحة تفتح حتى لو النت ضعيف أو مقطوع، وبيجيب أحدث نسخة لما النت يبقى متاح.
// طلبات السيرفر (script.google.com) مبتتخزنش أبدًا.
const CACHE = 'cb-shell-v25';
const SHELL = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/icon-round-192.png', './icons/app-booking-192.png', './icons/app-staff-192.png', './icons/icon-round-512.png', './icons/logo.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // السيرفر والخطوط والـ QR تعدّي عادي

  // الصفحة نفسها: من النت الأول، ولو مفيش نت من النسخة المحفوظة
  // كل صفحة بتتحفظ باسمها (index و staff و display)، مش كلهم على index
  if (req.mode === 'navigate') {
    const key = new Request(url.origin + url.pathname);
    e.respondWith(
      // no-cache: يسأل GitHub كل مرة (من غيره المتصفح بيفضل يعرض النسخة القديمة لحد 10 دقايق بعد الرفع)
      fetch(url.href, { cache: 'no-cache', credentials: 'same-origin' })
        .then((res) => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(key, copy)); } return res; })
        .catch(() => caches.match(key).then((hit) => hit || caches.match('./index.html')))
    );
    return;
  }
  // الأيقونات وباقي الملفات: المحفوظ الأول
  e.respondWith(caches.match(req).then((hit) => hit || fetch(req)));
});

// الضغط على الإشعار (نداء الدور، النداء الطارئ): يفتح التطبيق اللي طلّعه، أو يفتحه لو مقفول
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const want = (e.notification.data && e.notification.data.url) || './';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const hit = list.find((c) => c.url.indexOf(self.location.origin) === 0);
    if (hit) return hit.focus();
    return self.clients.openWindow(want);
  }));
});
