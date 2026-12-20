# BombaScope

Wi-Fi motion sensing for Android, with a camera Lens view, a magnetometer stud finder and a Room mode.

**Install the latest build on your phone:**
https://github.com/bombarules/BombaScope/releases/latest/download/BombaScope.apk

Every push to `main` builds a new APK and posts it under Releases.

- `assets/` — the app's pages: `dashboard.html`, `lens.html`, `dsp.js`
- `src/` — `MainActivity.java` (WebView, Wi-Fi sampling, camera permission, magnetometer)
- `AndroidManifest.xml` — for building on the phone in AIDE; `gradle/AndroidManifest.xml` is the copy GitHub builds with

Signing: without the `KEYSTORE_B64` and `KEYSTORE_PASS` repo secrets, each build is signed with a
throwaway debug key, so a new build may need the old app uninstalled first. Add those two
secrets (Settings > Secrets and variables > Actions) to sign every build with one fixed key.
