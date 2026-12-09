# Ruang Musik Android

Versi **0.4.0** (`com.carubra.ruangmusik`, versionCode `5`). APK launches owned HTTPS site `https://dev-ruangmusic.carubra.com` in Android Browser Helper Trusted Web Activity (TWA). Browser runtime hosts website and Spotify Web Playback SDK lifecycle. Android app is launcher only: no WebView, no JavaScript bridge, no native player claim, no cleartext traffic. Website JS owns player lifecycle and claim/release behavior.

## Website prerequisites for Codex

1. Publish `/.well-known/assetlinks.json` on `dev-ruangmusic.carubra.com` for package `com.carubra.ruangmusik` and SHA-256 signing fingerprints. Debug certificate SHA-256: `34:28:08:57:EC:96:AB:27:3E:E6:D9:F9:74:D6:F0:74:C1:8A:89:30:30:46:D6:5E:7D:4F:21:83:A2:C2:1B:2C`. Release fingerprint must be added after release signing is configured. Without successful Digital Asset Links verification, TWA falls back to Custom Tab.
2. Add player-only mobile route so launch avoids admin dashboard. Website code is outside Android scope.

TWA requires compatible browser/Chrome. TWA does not guarantee Spotify playback, EME compatibility, or background audio. Autoplay and Spotify Premium requirements may also limit playback. Room creation, Spotify linking, and WhatsApp pairing remain website/browser workflows.

## Build

From `android/`:

```powershell
./gradlew clean
./gradlew test lint assembleDebug
```

APK: `app/build/outputs/apk/debug/app-debug.apk`.

## Version and changelog

Set `versionName` and `versionCode` in `app/build.gradle.kts`. Record Android changes in [CHANGELOG.md](CHANGELOG.md).
