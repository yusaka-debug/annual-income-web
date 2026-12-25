// オフライン用 Service Worker。アプリを更新したら VERSION を上げる
const VERSION = 'aic-1.12.0';
const SHELL = ['./', 'index.html', 'css/app.css', 'js/app.js', 'js/data.js', 'js/calc.js', 'js/parse.js', 'js/pdfread.js', 'js/sync.js', 'js/syncqr.js', 'js/help.js', 'js/deduction.js',
  'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  // 同じドメインの別アプリ(のりもの維持費)のキャッシュは消さない
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('aic-') && k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.hostname.endsWith('google.com') || url.hostname.endsWith('googleusercontent.com')) return; // 同期は常に通信
  if (url.origin === location.origin) {
    // 自サイト: ネットワーク優先（更新をすぐ反映）、オフライン時はキャッシュ
    e.respondWith(fetch(req, { cache: 'no-cache' }).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match('index.html'))));
    return;
  }
  if (url.hostname === 'cdn.jsdelivr.net') {
    // CDN（アイコン・PDF/文字認識の部品）: キャッシュ優先
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
      return res;
    })));
  }
});
