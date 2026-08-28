# Backend Prompts — Access Wealth App Launch (PWA + Android)

The frontend is now an **installable app** (Progressive Web App) with an Android
package (TWA, `com.accesswealthhq.app`) that loads `https://accesswealthhq.com`
and calls the same Railway API. Use the prompts below with the backend
repo/agent so the API is app-ready.

Backend: `https://access-wealth-backend-production.up.railway.app/api` —
**host and all API contracts must stay unchanged.**

---

## Prompt 1 — Verify CORS + preflight for app origins (main one)

> The Access Wealth frontend now runs as an installed app (PWA + Android TWA)
> in addition to the browser. Audit CORS on every `/api/*` route and confirm:
> (1) `OPTIONS` preflight requests get a 200/204 response with
> `Access-Control-Allow-Origin` covering `https://accesswealthhq.com`,
> `https://www.accesswealthhq.com`, `http://localhost:4173`,
> `http://localhost:3000` and deploy-preview hosts; (2) `Authorization` and
> `Content-Type: application/json` are in `Access-Control-Allow-Headers`;
> (3) GET/POST/PUT/PATCH/DELETE are all in `Access-Control-Allow-Methods`;
> (4) error responses (401/403/429/500) include the same CORS headers so the
> app can read the JSON error body instead of a CORS failure. Production
> traffic is same-origin via the host proxy, so this mostly protects local dev
> and direct calls — verify it, don't loosen it.

## Prompt 2 — API contract freeze (the app depends on exact shapes)

> The installed app caches API GET responses for offline use and renders them
> field-by-field. Do not rename, remove, or change the type/shape of any
> existing response field on these endpoints: `/api/login`, `/api/register`,
> `/api/refresh-token`, `/api/user/sync`, `/api/user/:username`,
> `/api/packages`, `/api/active-investment`, deposits, withdrawals, tasks,
> daily-tasks claims, spin-win, referrals, airtime/data/bulk-sms purchases,
> support threads, and all admin endpoints. New fields are fine (additive);
> renames or type changes are breaking changes — coordinate with the frontend
> before shipping any. All error responses must keep the JSON shape
> `{ "success": false, "error": "message" }`, including 5xx and maintenance
> windows — never bare HTML or empty bodies.

## Prompt 3 — Cache-control and offline-friendly reads

> The app's service worker keeps a last-known-good copy of successful GET
> JSON responses (cleared when the user signs out). To keep offline mode
> useful and safe: (1) do NOT add `Cache-Control: no-store` or
> `Cache-Control: no-cache` to read endpoints such as `/api/user/sync`,
> `/api/packages`, `/api/active-investment`, `/api/referrals*`,
> `/api/tasks*`, `/api/broadcasts` — the app needs to be allowed to keep its
> own copy; (2) DO keep strict no-store semantics on anything you consider
> sensitive to persist (the service worker will still cache it — prefix those
> routes under `/api/admin/` which the app never caches, or tell the frontend
> to add the path to its never-cache list); (3) never put tokens, balances, or
> account identifiers in GET **URL query strings or path segments you later
> change** — cache keys are the full URL; (4) keep `/api/login`,
> `/api/refresh-token`, `/api/register`, `/api/logout`,
> `/api/forgot-password`, `/api/reset-password` exactly where they are — the
> app hard-bypasses caching for them.

## Prompt 4 — Health endpoint for connectivity checks

> Confirm `GET /api/health` (add it if missing) responds fast with HTTP 200
> and a small JSON body like `{ "status": "ok" }`, requires no auth, and is
> excluded from rate limiting. The app uses it to distinguish "you are
> offline" from "the server is down" and to drive the offline banner and
> auto-resync. Keep it under ~50 ms.

## Prompt 5 — Web Push endpoints (notifications, phase 2)

> The Android app manifest enables notifications. Add Web Push support so the
> app can receive "deposit approved", "withdrawal paid", "plan activated" and
> broadcast alerts while closed: (1) `GET /api/push/vapid-public-key` returns
> the VAPID public key as JSON; (2) `POST /api/push/subscribe` stores a Push
> API subscription (`{ endpoint, keys: { p256dh, auth } }`) for the
> authenticated user; (3) `DELETE /api/push/subscribe` (or POST
> `/api/push/unsubscribe`) removes it; (4) send pushes via the `web-push`
> library on the events above, with payload
> `{ title, body, url }` where `url` is an app route like `/dashboard.html`;
> (5) prune subscriptions that return 404/410 from the push service. Use
> Nigeria-friendly defaults: don't push between 23:00 and 07:00 Africa/Lagos
> unless the event is money-critical.

## Prompt 6 — Security tightening the app now expects

> Because the app persists sessions for weeks (standalone install behaves like
> a native app): (1) keep refresh tokens rotating and expire access tokens
> short-lived exactly as now — the app auto-refreshes via `/api/refresh-token`;
> (2) keep rate limits on `/api/login`, `/api/register`, `/api/forgot-password`
> and add per-account (not just per-IP) throttling so shared networks in Lagos
> offices/estates don't lock each other out; (3) on password change or
> "log out all sessions", revoke refresh tokens by family so installed apps are
> signed out too; (4) never return full card/bank numbers in GET responses the
> app caches — mask account numbers (e.g. `****8934`) and only reveal via a
> dedicated, non-cacheable POST.

## Prompt 7 — "Get the app" in transactional emails

> The backend sends the transactional emails (welcome, verification, password
> reset, deposit/withdrawal approvals, plan activation). Add a compact
> "Get the Access Wealth app" footer block to every template: deep-blue band
> `#112A46`, gold button `#d4af37` with dark text `#0b1421`, linking to
> `https://accesswealthhq.com/login.html` with copy "Open on your phone and
> choose **Install app** — works offline." Once the Play listing is live, swap
> the link for `https://play.google.com/store/apps/details?id=com.accesswealthhq.app`.

---

### Quick verification checklist for the backend after changes
- [ ] `OPTIONS /api/login` returns 204 with CORS headers
- [ ] `/api/login` 401 body is JSON with `error` message (not HTML)
- [ ] `GET /api/health` → 200 JSON, no auth, un-throttled
- [ ] No `no-store` on: `/api/user/sync`, `/api/packages`, `/api/active-investment`
- [ ] Bank account numbers masked in all GET responses
- [ ] Password change revokes refresh-token families
- [ ] (Phase 2) push subscribe/unsubscribe round-trip works
- [ ] All existing endpoints respond unchanged (contract smoke test)
