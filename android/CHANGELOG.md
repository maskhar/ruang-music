# Android APK Changelog

All Android changes recorded here. Version follows Semantic Versioning and must match `android/app/build.gradle.kts`.

## 0.4.0 — 2026-12-06

- Replace WebView wrapper with Android Browser Helper Trusted Web Activity (TWA), launching only `https://dev-ruangmusic.carubra.com`; browser runtime hosts website's Spotify SDK and lifecycle.
- No JavaScript bridge, native player implementation, or cleartext traffic. TWA falls back to Custom Tab until Digital Asset Links verification succeeds.
- Codex website prerequisite: publish `/.well-known/assetlinks.json` for package `com.carubra.ruangmusik` with SHA-256 fingerprints for both debug and release signing certificates. Add player-only mobile route to avoid admin dashboard.
- Requires compatible browser/Chrome. TWA does not guarantee Spotify playback, EME compatibility, or background audio.

## 0.3.0 — 2026-12-06

- Replace native login/dashboard with HTTPS-only allowlisted WebView host for dev Ruang Musik site.
- Web page retains session, room/player/queue/control and Spotify SDK/claim lifecycle ownership; Kotlin does not claim player.
- Enable JavaScript/DOM storage and third-party cookies for cross-origin Spotify SDK/session; disable mixed content and file/content access; no JS bridge.
- Add loading/error/retry, browser handling for safe external HTTPS links, back navigation, lifecycle pause/resume, WebView saved-state restore and disposal.
- POC caveats: WebView Spotify playback compatibility, Widevine/EME, autoplay/background playback, and Spotify Premium requirements are not guaranteed. Player-only route/mobile screen requires Codex web work if current site lacks it. Room creation, Spotify linking, WhatsApp pairing stay web/browser.

## 0.2.1 — 2026-12-06

- Align Android theme with Ruang Musik mobile web.
- Improve login, session, room, player status, and queue summary UI.

## 0.2.0 — 2026-12-06

- Add dev HTTPS login, session bootstrap, accessible rooms, and room status snapshot.
- Encrypt session cookie with Android Keystore; do not persist password.

## 0.1.0 — 2026-06-16

- Add native Android foundation, build version display, HTTPS URL validation, cleartext rejection, and backup disabled.
