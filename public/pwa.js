/**
 * pwa.js — Access Wealth app experience layer.
 *
 * Loaded on every page (see the PWA block injected into each <head>):
 *  1. Registers /sw.js so the app is installable and works offline.
 *  2. Shows a branded "Install App" button (Android/desktop) and native
 *     Add-to-Home-Screen instructions (iPhone/iPad).
 *  3. Shows a gold banner while offline — the app keeps working with the
 *     last synced data — and re-syncs the moment connectivity returns.
 *  4. Handles seamless app updates ("New version available → Refresh").
 *
 * No dependencies; safe to load before or after global.js.
 */
(function () {
    'use strict';

    if (window.location.protocol === 'file:') return; // local file browsing: skip
    if (!('serviceWorker' in navigator)) return;

    var DISMISS_KEY = 'aw_install_dismissed_at';
    var REDISPLAY_AFTER_MS = 3 * 24 * 60 * 60 * 1000; // re-offer install after 3 days

    function isInstalled() {
        return window.matchMedia('(display-mode: standalone)').matches
            || window.matchMedia('(display-mode: fullscreen)').matches
            || window.navigator.standalone === true; // iOS Safari
    }

    function isIos() {
        return /iphone|ipad|ipod/i.test(window.navigator.userAgent)
            || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    }

    function dismissedRecently() {
        var at = Number(localStorage.getItem(DISMISS_KEY) || 0);
        return at && (Date.now() - at) < REDISPLAY_AFTER_MS;
    }

    function el(tag, styles, text) {
        var node = document.createElement(tag);
        if (styles) node.style.cssText = styles;
        if (text != null) node.textContent = text;
        return node;
    }

    // ------------------------------------------------------------------
    // Service worker registration + update flow
    // ------------------------------------------------------------------
    var refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', function () {
        if (refreshing) return;
        refreshing = true;
        window.location.reload();
    });

    window.addEventListener('load', function () {
        navigator.serviceWorker.register('/sw.js').then(function (registration) {
            if (registration.waiting && navigator.serviceWorker.controller) {
                showUpdateToast(registration.waiting);
            }
            registration.addEventListener('updatefound', function () {
                var worker = registration.installing;
                if (!worker) return;
                worker.addEventListener('statechange', function () {
                    if (worker.state === 'installed' && navigator.serviceWorker.controller) {
                        showUpdateToast(worker);
                    }
                });
            });
        }).catch(function (err) {
            if (window.__AW_DEBUG__) console.warn('SW registration failed:', err);
        });

        updateOfflineBanner();
    });

    function showUpdateToast(worker) {
        if (document.getElementById('aw-update-toast')) return;
        var toast = el('div',
            'position:fixed;left:16px;right:16px;bottom:88px;z-index:99999;' +
            'max-width:440px;margin:0 auto;display:flex;gap:12px;align-items:center;' +
            'background:#112A46;color:#fff;border:1px solid rgba(212,175,55,.45);' +
            'border-radius:14px;padding:12px 16px;font:500 14px/1.4 Inter,system-ui,sans-serif;' +
            'box-shadow:0 16px 40px rgba(0,0,0,.5);');
        toast.id = 'aw-update-toast';
        var msg = el('span', 'flex:1', 'A new version of Access Wealth is ready.');
        var btn = el('button',
            'background:linear-gradient(135deg,#d4af37,#b8860b);color:#0b1421;border:0;' +
            'border-radius:10px;padding:8px 14px;font:700 13px Inter,system-ui,sans-serif;cursor:pointer;',
            'Refresh');
        btn.addEventListener('click', function () {
            worker.postMessage({ type: 'SKIP_WAITING' });
            btn.disabled = true;
            btn.textContent = 'Updating…';
        });
        toast.appendChild(msg);
        toast.appendChild(btn);
        document.body.appendChild(toast);
    }

    // ------------------------------------------------------------------
    // Offline / online connectivity banner
    // ------------------------------------------------------------------
    var offlineBanner = null;

    function updateOfflineBanner() {
        var offline = !navigator.onLine;
        if (offline && !offlineBanner) {
            offlineBanner = el('div',
                'position:fixed;top:0;left:0;right:0;z-index:99998;' +
                'display:flex;align-items:center;justify-content:center;gap:8px;' +
                'background:linear-gradient(135deg,#d4af37,#b8860b);color:#0b1421;' +
                'padding:8px 14px;padding-top:calc(8px + env(safe-area-inset-top));' +
                'font:600 13px/1.3 Inter,system-ui,-apple-system,sans-serif;' +
                'box-shadow:0 4px 18px rgba(0,0,0,.35);');
            offlineBanner.id = 'aw-offline-banner';
            offlineBanner.innerHTML = '<span aria-hidden="true">📡</span><span>You’re offline — showing your last synced data.</span>';
            document.body.prepend(offlineBanner);
        } else if (!offline && offlineBanner) {
            offlineBanner.remove();
            offlineBanner = null;
            showBackOnlineToast();
        }
    }

    function showBackOnlineToast() {
        var toast = el('div',
            'position:fixed;top:calc(12px + env(safe-area-inset-top));left:50%;transform:translateX(-50%);' +
            'z-index:99998;background:#112A46;color:#d4af37;border:1px solid rgba(212,175,55,.45);' +
            'border-radius:999px;padding:8px 18px;font:600 13px Inter,system-ui,sans-serif;' +
            'box-shadow:0 10px 28px rgba(0,0,0,.45);',
            'Back online — refreshing…');
        document.body.appendChild(toast);
        // Re-run the master sync so balances/plans reflect the server state.
        try {
            if (typeof window.globalSync === 'function') window.globalSync();
        } catch (_) { /* page handles its own refresh */ }
        window.dispatchEvent(new Event('accessWealthBackOnline'));
        setTimeout(function () { toast.remove(); }, 2600);
    }

    window.addEventListener('offline', updateOfflineBanner);
    window.addEventListener('online', updateOfflineBanner);

    // ------------------------------------------------------------------
    // Offline data privacy: cleared from global.js on sign-out/session end.
    // ------------------------------------------------------------------
    window.AW_clearOfflineData = function () {
        if (navigator.serviceWorker && navigator.serviceWorker.controller) {
            navigator.serviceWorker.controller.postMessage({ type: 'AW_CLEAR_API_CACHE' });
        }
    };

    // ------------------------------------------------------------------
    // Install prompt (Android/desktop + iOS instructions)
    // ------------------------------------------------------------------
    var deferredPrompt = null;

    window.addEventListener('beforeinstallprompt', function (event) {
        event.preventDefault();
        deferredPrompt = event;
        if (!isInstalled() && !dismissedRecently()) showInstallButton();
    });

    window.addEventListener('appinstalled', function () {
        deferredPrompt = null;
        removeInstallUi();
    });

    function showInstallButton() {
        if (document.getElementById('aw-install-btn')) return;
        var btn = el('button',
            'position:fixed;bottom:calc(18px + env(safe-area-inset-bottom));left:50%;transform:translateX(-50%);' +
            'z-index:99997;display:flex;align-items:center;gap:10px;' +
            'background:linear-gradient(135deg,#d4af37,#b8860b);color:#0b1421;border:0;' +
            'border-radius:999px;padding:12px 22px;cursor:pointer;' +
            'font:800 15px Inter,system-ui,sans-serif;letter-spacing:.2px;' +
            'box-shadow:0 14px 34px rgba(212,175,55,.35),0 6px 16px rgba(0,0,0,.45);');
        btn.id = 'aw-install-btn';
        btn.innerHTML = '<span aria-hidden="true">⬇</span> Install Access Wealth App';
        btn.addEventListener('click', function () {
            if (!deferredPrompt) return;
            deferredPrompt.prompt();
            deferredPrompt.userChoice.finally(function () { deferredPrompt = null; });
            removeInstallUi();
        });
        var close = el('button',
            'position:fixed;bottom:calc(30px + env(safe-area-inset-bottom));left:calc(50% + 150px);z-index:99997;' +
            'width:26px;height:26px;border-radius:50%;border:1px solid rgba(255,255,255,.25);' +
            'background:rgba(17,42,70,.9);color:#8a99af;font:600 12px/1 Inter,system-ui,sans-serif;cursor:pointer;',
            '✕');
        close.id = 'aw-install-close';
        close.setAttribute('aria-label', 'Hide install button');
        close.addEventListener('click', function () {
            localStorage.setItem(DISMISS_KEY, String(Date.now()));
            removeInstallUi();
        });
        document.body.appendChild(btn);
        document.body.appendChild(close);
    }

    function showIosInstallSheet() {
        if (document.getElementById('aw-ios-sheet')) return;
        var sheet = el('div',
            'position:fixed;left:16px;right:16px;bottom:20px;z-index:99999;max-width:440px;margin:0 auto;' +
            'background:#112A46;color:#e8edf5;border:1px solid rgba(212,175,55,.45);border-radius:16px;' +
            'padding:16px 18px;font:400 14px/1.55 Inter,system-ui,sans-serif;' +
            'box-shadow:0 16px 40px rgba(0,0,0,.55);');
        sheet.id = 'aw-ios-sheet';
        sheet.innerHTML =
            '<strong style="color:#d4af37">Install the Access Wealth app</strong><br>' +
            'Tap <strong>Share</strong> <span aria-hidden="true">⎋</span> in Safari, then choose ' +
            '<strong>“Add to Home Screen”</strong> to install Access Wealth on your device.';
        var close = el('button',
            'position:absolute;top:8px;right:10px;background:none;border:0;color:#8a99af;' +
            'font-size:16px;cursor:pointer;',
            '✕');
        close.addEventListener('click', function () {
            localStorage.setItem(DISMISS_KEY, String(Date.now()));
            sheet.remove();
        });
        sheet.appendChild(close);
        document.body.appendChild(sheet);
    }

    function removeInstallUi() {
        ['aw-install-btn', 'aw-install-close'].forEach(function (id) {
            var node = document.getElementById(id);
            if (node) node.remove();
        });
    }

    // ------------------------------------------------------------------
    // Web Push — instant alerts for deposits, withdrawals, plan activation.
    // Backend endpoints (verified live): GET /api/push/vapid-public-key,
    // POST /api/push/subscribe, DELETE /api/push/subscribe (fallback
    // POST /api/push/unsubscribe). Backend prunes dead subscriptions and
    // honours Lagos quiet hours.
    // ------------------------------------------------------------------
    var PUSH_DISMISS_KEY = 'aw_push_dismissed_at';
    var PUSH_POSTED_KEY = 'aw_push_posted_at';

    function pushSupported() {
        return 'PushManager' in window && 'Notification' in window
            && window.location.protocol === 'https:';
    }

    function apiBase() {
        return window.ACCESS_WEALTH_API_BASE_URL || '/api';
    }

    function urlBase64ToUint8Array(base64String) {
        var padding = '='.repeat((4 - (base64String.length % 4)) % 4);
        var base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
        var raw = window.atob(base64);
        var out = new Uint8Array(raw.length);
        for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
        return out;
    }

    function extractVapidKey(data) {
        return (data && (data.key || data.publicKey || data.vapidPublicKey || data.vapid_public_key)) || '';
    }

    async function subscribePush() {
        var token = localStorage.getItem('token');
        if (!token) return false;
        var registration = await navigator.serviceWorker.ready;
        var keyResponse = await fetch(apiBase() + '/push/vapid-public-key');
        var vapidKey = extractVapidKey(await keyResponse.json());
        if (!vapidKey) throw new Error('No VAPID key from server');
        var subscription = await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(vapidKey)
        });
        var post = await fetch(apiBase() + '/push/subscribe', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': 'Bearer ' + token
            },
            body: JSON.stringify(subscription.toJSON())
        });
        if (!post.ok) throw new Error('Push subscribe rejected: ' + post.status);
        localStorage.setItem(PUSH_POSTED_KEY, String(Date.now()));
        return true;
    }

    async function ensurePushSubscription() {
        // Runs quietly for returning users who already granted permission:
        // creates the subscription if missing and refreshes the server copy
        // at most weekly.
        try {
            var registration = await navigator.serviceWorker.ready;
            var existing = await registration.pushManager.getSubscription();
            var lastPost = Number(localStorage.getItem(PUSH_POSTED_KEY) || 0);
            var stale = (Date.now() - lastPost) > 7 * 24 * 60 * 60 * 1000;
            if (!existing || stale) await subscribePush();
        } catch (err) {
            if (window.__AW_DEBUG__) console.warn('Push ensure failed:', err);
        }
    }

    window.AW_unsubscribePush = function () {
        if (!pushSupported()) return;
        navigator.serviceWorker.ready.then(async function (registration) {
            var subscription = await registration.pushManager.getSubscription();
            if (!subscription) return;
            var token = localStorage.getItem('token');
            var headers = { 'Content-Type': 'application/json' };
            if (token) headers.Authorization = 'Bearer ' + token;
            var body = JSON.stringify({ endpoint: subscription.endpoint });
            try {
                await fetch(apiBase() + '/push/subscribe', { method: 'DELETE', headers: headers, body: body });
            } catch (_) {
                try {
                    await fetch(apiBase() + '/push/unsubscribe', { method: 'POST', headers: headers, body: body });
                } catch (_) { /* backend prunes dead subscriptions anyway */ }
            }
            try { await subscription.unsubscribe(); } catch (_) {}
        }).catch(function () {});
    };

    function showPushPrompt() {
        if (document.getElementById('aw-push-card')) return;
        var card = el('div',
            'position:fixed;left:16px;right:16px;bottom:calc(84px + env(safe-area-inset-bottom));' +
            'z-index:99996;max-width:420px;margin:0 auto;background:#112A46;color:#e8edf5;' +
            'border:1px solid rgba(212,175,55,.45);border-radius:16px;padding:14px 16px;' +
            'font:400 14px/1.5 Inter,system-ui,sans-serif;box-shadow:0 16px 40px rgba(0,0,0,.55);');
        card.id = 'aw-push-card';
        card.innerHTML =
            '<strong style="color:#d4af37">🔔 Never miss a payment</strong><br>' +
            '<span style="color:#8fa0b9">Get instant alerts when deposits clear, withdrawals are paid, and plans activate.</span>';
        var row = el('div', 'display:flex;gap:10px;margin-top:12px;');
        var enable = el('button',
            'flex:1;background:linear-gradient(135deg,#d4af37,#b8860b);color:#0b1421;border:0;' +
            'border-radius:10px;padding:10px 14px;font:700 13px Inter,system-ui,sans-serif;cursor:pointer;',
            'Enable alerts');
        enable.addEventListener('click', async function () {
            enable.disabled = true;
            enable.textContent = 'Enabling…';
            try {
                var permission = await Notification.requestPermission();
                if (permission === 'granted') await subscribePush();
                card.remove();
            } catch (err) {
                enable.disabled = false;
                enable.textContent = 'Try again';
                if (window.__AW_DEBUG__) console.warn('Push enable failed:', err);
            }
        });
        var later = el('button',
            'background:none;border:1px solid rgba(255,255,255,.2);color:#8a99af;border-radius:10px;' +
            'padding:10px 14px;font:600 13px Inter,system-ui,sans-serif;cursor:pointer;',
            'Not now');
        later.addEventListener('click', function () {
            localStorage.setItem(PUSH_DISMISS_KEY, String(Date.now()));
            card.remove();
        });
        row.appendChild(enable);
        row.appendChild(later);
        card.appendChild(row);
        document.body.appendChild(card);
    }

    function initPush() {
        if (!pushSupported()) return;
        if (!localStorage.getItem('token')) return; // signed-out users: nothing to subscribe
        if (Notification.permission === 'granted') {
            ensurePushSubscription();
            return;
        }
        if (Notification.permission !== 'default') return; // denied: stay quiet
        var dismissedAt = Number(localStorage.getItem(PUSH_DISMISS_KEY) || 0);
        if (dismissedAt && (Date.now() - dismissedAt) < REDISPLAY_AFTER_MS) return;
        // Delay so it never stacks on top of the install prompt.
        setTimeout(showPushPrompt, 6000);
    }

    window.addEventListener('load', initPush);

    // iOS never fires beforeinstallprompt — offer instructions instead.
    if (isIos() && !isInstalled() && !dismissedRecently()) {
        window.addEventListener('load', function () {
            setTimeout(showIosInstallSheet, 2500);
        });
    }
})();
