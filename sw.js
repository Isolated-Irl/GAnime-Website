/* GAnime service worker (P2 PWA — v2).
   App shell only. NEVER caches API / tracker / auth / addon /
   stream responses: only same-origin GET requests for the
   shell (HTML/JS/CSS/manifest/icons) are handled, network-first
   so deploys land immediately, cache as offline fallback.
   Cross-origin requests (AniList, Firebase, addons, images,
   video) pass through untouched. */
const CACHE = 'ganime-shell-v78';
const SHELL = [
    './', './index.html', './manifest.webmanifest',
    './css/style.css', './css/auth.css', './css/profile-editor.css', './css/material-home.css',
    './css/profiles.css',
    './css/settings.css',
    './css/calendar.css',
    './css/home-details.css',
    './css/search-rails.css',
    './css/library-tracking.css',
    './css/addons.css',
    './css/streams-player.css',
    './css/shell-overrides.css',
    './css/responsive.css',
    './css/final-overrides.css', './css/enhanced.css',
    './css/enhanced-background-glass.css',
    './css/enhanced-topbar.css',
    './css/enhanced-feedback.css',
    './css/enhanced-search.css',
    './css/enhanced-home.css',
    './css/enhanced-details.css',
    './css/enhanced-library-calendar.css',
    './css/enhanced-streams-insights.css',
    './css/enhanced-player.css',
    './css/enhanced-responsive.css',
    './js/config.js', './js/firebase.js', './js/storage.js',
    './js/trackstore.js', './js/firestore.js', './js/anilist.js',
    './js/addons.js', './js/player.js',
    './js/player/styles-controls.js',
    './js/player/skip-times.js',
    './js/player/open.js',
    './js/player/tracks.js',
    './js/player/progress.js',
    './js/player/subtitles.js',
    './js/player/transport.js',
    './js/player/panels-sources.js',
    './js/player/teardown.js', './js/app.js',
    './js/app/auth.js',
    './js/app/profiles.js',
    './js/app/navigation.js',
    './js/app/calendar.js',
    './js/app/routing.js',
    './js/app/title-cache.js',
    './js/app/home.js',
    './js/app/search.js',
    './js/app/details.js',
    './js/app/tracking-editor.js',
    './js/app/streams.js',
    './js/app/settings.js',
    './js/app/tracker-connections.js',
    './js/app/tracker-lists.js',
    './js/app/library.js',
    './js/app/preferences.js',
    './js/app/addon-manager.js',
    './js/app/theme-dialogs.js',
    './js/tracker/core.js',
    './js/tracker/progress.js',
    './js/tracker/outbox.js',
    './js/app/boot.js',
    './js/ui-core.js', './js/anilist-extra.js', './js/player-plus.js', './js/enhancements.js',
    './icons/icon-192.png', './icons/icon-512.png'
];

self.addEventListener('install', event => {
    event.waitUntil(
        caches.open(CACHE)
            .then(cache => cache.addAll(SHELL))
            .then(() => self.skipWaiting())
            .catch(err => {
                try { console.warn('[GAnime SW] precache failed:', err && err.message || err); } catch (_) {}
            })
    );
});

self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys()
            .then(keys => Promise.all(keys.filter(k => k.startsWith('ganime-shell-') && k !== CACHE).map(k => caches.delete(k))))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', event => {
    const req = event.request;
    if (req.method !== 'GET') return;
    const url = new URL(req.url);
    if (url.origin !== self.location.origin) return;
    // Decoder chunks must never be substituted with cached app HTML.
    if (url.pathname.includes('/vendor/libmedia-')) return;
    // OAuth bounce page and Digital Asset Links must always hit the network directly.
    if (url.pathname === '/app-oauth' || url.pathname === '/app-oauth.html' || url.pathname.startsWith('/.well-known/')) return;
    if (req.headers.has('Range')) return;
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
            .catch(async () => {
                const hit = await caches.match(req);
                if (hit) return hit;
                if (req.mode === 'navigate') {
                    const page = await caches.match('./index.html');
                    if (page) return page;
                }
                return Response.error();
            })
    );
});
