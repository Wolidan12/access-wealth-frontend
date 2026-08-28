# android/ — TWA build configuration

This folder intentionally contains **only** `twa-manifest.json` (Bubblewrap's
project definition for the Access Wealth Android app).

Do **not** commit the generated Gradle project or signing keys — both are
gitignored. Run a build and Bubblewrap recreates the Android project here:

    npm run android:build
    # or fully automated in CI: Actions tab → "Build Android App (APK + AAB)"

Full instructions: [docs/ANDROID-APP.md](../docs/ANDROID-APP.md)
