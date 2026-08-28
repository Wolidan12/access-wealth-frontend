/**
 * Access Wealth service worker — turns the site into an installable,
 * offline-capable application (PWA / Android TWA foundation).
 *
 * Strategy:
 *  - App shell (every page, stylesheet, script, icon, brand image) is
 *    precached on install, so the whole app opens with zero connectivity.
 *  - Page navigations: network first → cached copy → branded offline page.
 *  - API GET responses: network first → last-known-good cached copy, so the
 *    dashboard, balances, referrals, tasks, invoices, etc. still render the
 *    most recent synced data while offline ("full offline" mode).
 *  - API writes (POST/PUT/DELETE) and auth endpoints are NEVER cached — money
 *    movements always require a live server response.
 *  - Cached account data is wiped when the user signs out (CLEAR_API_CACHE).
 *
 * Bump AW_SW_VERSION on every deploy that changes files in APP_SHELL so
 * installed apps pick up the new build on their next launch.
 */
const AW_SW_VERSION = 'aw-1.0.3';
const SHELL_CACHE = `${AW_SW_VERSION}-shell`;
const STATIC_CACHE = `${AW_SW_VERSION}-static`;
const API_CACHE = `${AW_SW_VERSION}-api`;

const OFFLINE_URL = '/offline.html';

// Every route of the multi-page app + shared assets. Keep in sync with public/.
const APP_SHELL = [
    '/',
    '/index.html',
    '/login.html',
    '/register.html',
    '/forgot-password.html',
    '/reset-password.html',
    '/activation.html',
    '/dashboard.html',
    '/deposit.html',
    '/withdraw.html',
    '/bank-details.html',
    '/profile-settings.html',
    '/referral.html',
    '/daily-tasks.html',
    '/spin-win.html',
    '/sponsored-posts.html',
    '/advertise.html',
    '/banner-ads.html',
    '/airtime.html',
    '/data.html',
    '/bulk-sms.html',
    '/buy-courses.html',
    '/invoice.html',
    '/payment-links.html',
    '/privacy.html',
    '/terms.html',
    '/support.html',
    '/support-agent.html',
    '/admin.html',
    '/admin-users.html',
    '/offline.html',
    '/styles.css',
    '/brand.css',
    '/dashboard-theme.css',
    '/global.js',
    '/brand.js',
    '/signin.js',
    '/pwa.js',
    '/manifest.json',
    '/favicon.ico',
    '/logo192.png',
    '/access-wealth-logo.png',
    '/access-wealth-hero.png.png',
    '/icons/icon-192.png',
    '/icons/icon-512.png',
    '/icons/icon-maskable-192.png',
    '/icons/icon-maskable-512.png',
    '/icons/apple-touch-icon.png'
];

// Third-party static assets worth keeping (fonts, icons, generated avatars).
const CACHEABLE_ORIGINS = [
    'fonts.googleapis.com',
    'fonts.gstatic.com',
    'cdnjs.cloudflare.com',
    'ui-avatars.com'
];

// Auth, admin, push, and health surfaces are always answered by the live
// network. /api/health in particular must never be served from cache — a
// cached 200 would mask a real outage (backend marks it no-store).
const API_NEVER_CACHE = /\/api\/(login|register|logout|refresh-token|forgot-password|reset-password|admin|health|push)(\/|$|\?)/;

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(SHELL_CACHE)
            .then((cache) => cache.addAll(APP_SHELL))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
        const keep = new Set([SHELL_CACHE, STATIC_CACHE, API_CACHE]);
        const names = await caches.keys();
        await Promise.all(names.map((name) => (keep.has(name) ? undefined : caches.delete(name))));
        await self.clients.claim();
    })());
});

self.addEventListener('message', (event) => {
    const type = event.data && event.data.type;
    if (type === 'SKIP_WAITING') {
        self.skipWaiting();
    } else if (type === 'AW_CLEAR_API_CACHE') {
        // Signed out / session ended: remove cached account data so a second
        // user of this device never sees the previous person's finances.
        event.waitUntil(caches.delete(API_CACHE));
    }
});

// ---------------------------------------------------------------------------
// Web Push (backend: /api/push/*) — deposit/withdrawal/plan/broadcast alerts.
// ---------------------------------------------------------------------------
self.addEventListener('push', (event) => {
    let payload = {};
    try {
        payload = event.data ? event.data.json() : {};
    } catch (_) {
        payload = { title: 'Access Wealth', body: event.data ? event.data.text() : '' };
    }
    const title = payload.title || 'Access Wealth';
    event.waitUntil(self.registration.showNotification(title, {
        body: payload.body || '',
        icon: '/icons/icon-192.png',
        badge: '/icons/icon-192.png',
        tag: payload.tag || 'access-wealth',
        renotify: Boolean(payload.tag),
        data: { url: payload.url || '/dashboard.html' }
    }));
});

self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const url = (event.notification.data && event.notification.data.url) || '/dashboard.html';
    event.waitUntil((async () => {
        const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        for (const client of windows) {
            if (client.url.startsWith(self.location.origin) && 'focus' in client) {
                try { await client.navigate(url); } catch (_) { /* older clients */ }
                return client.focus();
            }
        }
        return self.clients.openWindow(url);
    })());
});

self.addEventListener('fetch', (event) => {
    const { request } = event;

    // Writes and non-GET traffic go straight to the network. Offline failures
    // surface in the app's own error handling (plus the pwa.js offline banner).
    if (request.method !== 'GET') return;

    const url = new URL(request.url);
    const sameOrigin = url.origin === self.location.origin;

    // API GETs: network first, fall back to the last synced copy.
    if (url.pathname.startsWith('/api/')) {
        if (!API_NEVER_CACHE.test(url.pathname) && sameOrigin) {
            event.respondWith(networkFirstApi(request));
        }
        return;
    }

    // Full-page navigations: fresh page when online, cached page when offline.
    if (request.mode === 'navigate') {
        event.respondWith(networkFirstPage(request));
        return;
    }

    // Same-origin static assets and trusted CDN assets: stale-while-revalidate.
    if (sameOrigin || CACHEABLE_ORIGINS.includes(url.hostname)) {
        event.respondWith(staleWhileRevalidate(request));
    }
});

async function networkFirstPage(request) {
    const cache = await caches.open(SHELL_CACHE);
    try {
        const response = await fetch(request);
        if (response.ok && !request.url.includes('/api/')) {
            cache.put(request, response.clone());
        }
        return response;
    } catch (_) {
        const cached = await caches.match(request, { ignoreSearch: true })
            || await caches.match(new URL(request.url).pathname, { ignoreSearch: true });
        return cached || caches.match(OFFLINE_URL);
    }
}

async function networkFirstApi(request) {
    try {
        const response = await fetch(request);
        const contentType = response.headers.get('content-type') || '';
        if (response.ok && contentType.includes('application/json')) {
            const cache = await caches.open(API_CACHE);
            await cache.put(request, response.clone());
        }
        return response;
    } catch (_) {
        const cached = await caches.match(request, { ignoreVary: true });
        if (cached) return cached;
        return new Response(JSON.stringify({
            error: 'offline',
            message: 'You are offline. Reconnect to load fresh data.'
        }), {
            status: 503,
            headers: { 'Content-Type': 'application/json', 'X-AW-Offline': 'true' }
        });
    }
}

async function staleWhileRevalidate(request) {
    const cache = await caches.open(STATIC_CACHE);
    const cached = await cache.match(request, { ignoreSearch: false });
    const fetched = fetch(request).then((response) => {
        if (response.ok) cache.put(request, response.clone());
        return response;
    }).catch(() => cached);
    return cached || fetched;
}
