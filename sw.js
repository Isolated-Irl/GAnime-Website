/* GAnime service worker (P2 PWA — v2).
   App shell only. NEVER caches API / tracker / auth / addon /
   stream responses: only same-origin GET requests for the
   shell (HTML/JS/CSS/manifest/icons) are handled, network-first
   so deploys land immediately, cache as offline fallback.
   Cross-origin requests (AniList, Firebase, addons, images,
   video) pass through untouched. */
const CACHE = 'ganime-shell-v2';
const SHELL = [
    './', './index.html', './manifest.webmanifest',
    './css/style.css', './css/enhanced.css',
    './js/config.js', './js/firebase.js', './js/storage.js',
    './js/trackstore.js', './js/firestore.js', './js/anilist.js',
    './js/addons.js', './js/player.js', './js/app.js',
    './js/ui-core.js', './js/anilist-extra.js', './js/player-plus.js', './js/enhancements.js',
    './icons/icon-192.png', './icons/icon-512.png'
];

self.addEventListener('install', event => {
    event.waitUntil(
        caches.open(CACHE)
            .then(cache => cache.addAll(SHELL))
            .then(() => self.skipWaiting())
            .catch(() => {})
    );
});

self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys()
            .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', event => {
    const req = event.request;
    if (req.method !== 'GET') return;
    const url = new URL(req.url);
    if (url.origin !== self.location.origin) return;
    const isShell = /\.(?:html|js|css|webmanifest|png|woff2)$/.test(url.pathname) || url.pathname.endsWith('/');
    if (!isShell) return;
    event.respondWith(
        fetch(req)
            .then(res => {
                if (res && res.ok) {
                    const copy = res.clone();
                    caches.open(CACHE).then(cache => cache.put(req, copy)).catch(() => {});
                }
                return res;
            })
            .catch(() => caches.match(req, { ignoreSearch: true })
                .then(hit => hit || caches.match('./index.html')))
    );
});
