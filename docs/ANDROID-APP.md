# Access Wealth as an App

Access Wealth is now an **installable application** (Progressive Web App) with an
**Android package** (APK/AAB) you can distribute directly or publish on Google Play.

```
┌─────────────────────────────┬──────────────────────────────────────────────┐
│ What you get                │ How                                          │
├─────────────────────────────┼──────────────────────────────────────────────┤
│ Installable app (today)     │ PWA — every visitor can install it from the  │
│ Android + iPhone + desktop  │ browser. Full-screen, home-screen icon,      │
│                             │ works offline with last-synced data.         │
├─────────────────────────────┼──────────────────────────────────────────────┤
│ Real Android app file (.apk)│ Android/TWA build in this repo — one GitHub  │
│ sideload or Play Store      │ Action click, or PWABuilder, or Bubblewrap.  │
└─────────────────────────────┴──────────────────────────────────────────────┘
```

---

## 1. The installable app (works right now)

Once this branch is deployed (Netlify/Vercel serve `public/` as-is), every page:

- shows an **“Install Access Wealth App”** button on Android/desktop Chrome/Edge
- opens **full-screen standalone** from a home-screen icon named *Access Wealth*
- shows **iPhone/iPad users** “Share → Add to Home Screen” instructions
- keeps working **offline**: the whole app shell is precached; pages fall back
  to the last synced data (balances, referrals, tasks…) with a gold
  *“You’re offline — showing your last synced data”* banner, and re-sync
  automatically when the connection returns
- never caches **auth endpoints or money-writing requests**; the offline data
  cache is wiped on sign-out (`AW_CLEAR_API_CACHE`)

### When you change the app

Bump `AW_SW_VERSION` in `public/sw.js` (e.g. `aw-1.0.1`) on each deploy so
installed apps pick up new files. Users see a “new version available — Refresh”
toast automatically.

---

## 2. Building the Android app

The Android package is a **Trusted Web Activity (TWA)** — Google’s official way
to ship a PWA in the Play Store. Everything is preconfigured in
[`android/twa-manifest.json`](../android/twa-manifest.json).
Package ID: **`com.accesswealthhq.app`**, host: **`accesswealthhq.com`**.

### Required first: deploy this branch

The TWA loads `https://accesswealthhq.com`, and verifies against
`https://accesswealthhq.com/.well-known/assetlinks.json`, so merge/deploy this
branch first. That file is already in `public/.well-known/assetlinks.json`.

### Option A — GitHub Actions (recommended, zero installs)

**Actions tab → “Build Android App (APK + AAB)” → Run workflow.**

The workflow (`.github/workflows/android-build.yml`) sets up JDK + Android SDK +
Bubblewrap, builds, and uploads two artifacts:

| Artifact | Use |
|---|---|
| `app-release-signed.apk` | Share directly (sideload / testers) |
| `app-release.aab` | Upload to Google Play Console |

**To sign with the official release key** (so the app opens truly full-screen —
no browser URL bar), add these **repo secrets** (Settings → Secrets and
variables → Actions). The key was generated for you and lives outside git at
`~/android-app/` in your workspace — treat it like a password:

| Secret | Value |
|---|---|
| `AW_KEYSTORE_B64` | `base64 -w0 ~/android-app/signing.keystore` |
| `AW_KEYSTORE_PASSWORD` | `storePassword=` from `~/android-app/keystore.properties` |
| `AW_KEY_ALIAS` | `access-wealth` |
| `AW_KEY_PASSWORD` | `keyPassword=` from `~/android-app/keystore.properties` |

Without secrets the build falls back to a throwaway dev key (fine for testing;
the run log prints its fingerprint if you want to add it to `assetlinks.json`).

### Option B — PWABuilder.com (easiest, no CLI)

1. Deploy this branch, then open <https://www.pwabuilder.com>
2. Enter `https://accesswealthhq.com` → it scores the PWA (manifest ✓ service
   worker ✓ offline ✓ icons ✓)
3. **Package for Android** → options → set package ID `com.accesswealthhq.app`,
   version `1.0.0`, and upload your signing key — or let it generate one and
   copy the printed SHA-256 fingerprint into `public/.well-known/assetlinks.json`

### Option C — Bubblewrap locally

```bash
npm install -g @bubblewrap/cli
npm run android:doctor     # checks JDK + Android SDK, offers to install them
npm run android:build      # uses android/twa-manifest.json, prompts for key passwords
# → android/app/build/outputs/apk/release/app-release-signed.apk
# → android/app/build/outputs/bundle/release/app-release.aab
```

Requires JDK 17 and the Android SDK (Bubblewrap’s doctor installs both).
Regenerate the Gradle project after changing `twa-manifest.json` with
`npx @bubblewrap/cli update --directory android`.

---

## 3. Google Play checklist

1. Play Console account ($25 one-time): <https://play.google.com/console>
2. Create app → upload `app-release.aab` (upload key must be the signing key
   above, or enroll in Play App Signing and use its certificate instead)
3. Store listing: name **Access Wealth**, icons/screenshots from
   `public/icons/` + phone screenshots
4. Content rating + Data safety: the app reads account data from your own API
   only; no ads SDKs, no background location
5. Roll out internal → closed → production testing

## 4. Keeping app + site in sync

- Both load the same `public/` files — one codebase, no fork.
- New release: bump `appVersionCode`/`appVersionName` in
  `android/twa-manifest.json` (or pass them as workflow inputs), bump
  `AW_SW_VERSION` in `public/sw.js`, redeploy, rebuild.
- `android/` never needs the Gradle project committed — the workflow recreates
  it (see `.gitignore`).
