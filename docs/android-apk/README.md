# Rancangan Android APK — Ruang Musik · Carubra

Status: **rancangan awal / historis**
Pemilik Android: workstream Android Studio
Pemilik website/backend: workstream Codex
Dokumen ini menetapkan batas integrasi agar kedua workstream dapat berjalan terpisah.

Implementasi Android yang saat ini ada adalah launcher Trusted Web Activity (TWA) untuk website development, bukan aplikasi native Kotlin/Compose sesuai rancangan MVP di bawah. Rancangan native ini belum menjadi spesifikasi implementasi aktif.

## Ringkasan keputusan

APK menjadi **client Android native** untuk login, dashboard ruang, antrean, pengaturan, dan kontrol. Backend Node.js/Express yang ada tetap menjadi sumber data dan layanan; APK tidak membawa salinan backend, database SQLite, token rahasia, atau integrasi WAHA.

Playback Spotify tetap mengikuti arsitektur saat ini: Spotify Web Playback SDK berjalan di browser yang didukung. APK Android tidak menjanjikan audio Spotify native atau pemrosesan EQ. Tahap pertama APK mengelola dan memantau player browser; kontrol playback hanya tersedia jika API backend dan player aktif mendukungnya.

Arsitektur yang disarankan: aplikasi Kotlin + Jetpack Compose, dengan Retrofit/OkHttp untuk HTTP, WebSocket untuk pembaruan realtime, DataStore untuk preferensi non-rahasia, dan Android Keystore-backed storage hanya bila token sesi perlu disimpan. Detail pustaka dikunci saat implementasi setelah memeriksa versi Android dan pola API backend.

## Tujuan

- Memberi operator dan anggota akses Android yang nyaman ke ruang dan antrean.
- Memakai akun, otorisasi, room membership, dan data yang sama dengan web.
- Menampilkan status player dan perubahan antrean realtime.
- Menjaga pemisahan kerja: Codex mengubah website/backend; Android Studio membangun APK.
- Menghindari klaim playback native Spotify yang belum didukung.

## Bukan tujuan tahap pertama

- Mengganti atau mengemas seluruh server dalam APK.
- Memindahkan database/rahasia server ke perangkat.
- Memutar audio Spotify secara native dari APK.
- Equalizer untuk audio Spotify.
- Mengubah workflow WhatsApp/WAHA atau operasi produksi.
- Menggunakan WebView sebagai jalan pintas untuk mengontrol sesi browser lintas perangkat.

## Arsitektur

```text
APK Android (Kotlin / Compose)
  ├── HTTPS REST API ───────────────┐
  └── WSS realtime (jika tersedia) ─┤
                                    v
                         Backend Carubra yang di-host
                          ├── autentikasi dan identitas
                          ├── ruang/keanggotaan/role
                          ├── antrean dan riwayat SQLite
                          ├── integrasi Spotify
                          └── integrasi WhatsApp/WAHA

Browser player yang didukung ── Spotify Web Playback SDK ── Audio
```

APK hanya berkomunikasi dengan endpoint publik HTTPS/WSS yang terdokumentasi. Jangan menyambungkan APK langsung ke SQLite, jaringan Docker, WAHA, atau kredensial internal.

## Cakupan MVP

1. Login/logout memakai mekanisme autentikasi backend yang sama atau mekanisme token API yang disepakati.
2. Dashboard: daftar ruang yang boleh diakses, role, jumlah antrean, dan status integrasi.
3. Detail ruang: request aktif, antrean menunggu, requester, status koneksi player.
4. Operasi antrean sesuai izin: tambah request lagu, hapus request menunggu, clear queue, dan refresh.
5. Kontrol operator sesuai API/otorisasi: pause, resume, next/skip, stop, volume.
6. Pembaruan realtime melalui WebSocket; fallback refresh/polling dengan interval konservatif.
7. Error/loading/empty/offline state, retry aman, dan pesan tindakan yang jelas.

Hak akses wajib ditegakkan server-side. APK boleh menyembunyikan kontrol berdasarkan role, tetapi penyembunyian UI bukan kontrol keamanan.

## Layar dan navigasi awal

- Login.
- Dashboard ruang.
- Detail ruang / Player dan antrean.
- Form tambah lagu/request.
- Pengaturan ruang (fitur yang endpoint-nya tersedia saja).
- Akun, sesi, logout.

Gunakan navigasi Compose dan state per layar/ViewModel. Simpan ruang terakhir hanya sebagai preferensi lokal; validasi akses ulang terhadap server saat startup.

## Kontrak kerja dengan Codex

Sebelum integrasi Android, workstream website/backend perlu menyediakan atau mengonfirmasi:

- Base URL development HTTPS dan cara memperoleh konfigurasi environment.
- OpenAPI/daftar endpoint, request/response JSON, pagination, kode error.
- Login, refresh token, logout, expiry, cookie/token, CSRF bila relevan.
- Endpoint dashboard, ruang, antrean, request, operasi player, dan role.
- Protokol WebSocket: autentikasi, subscribe per room, event schema, reconnect.
- Idempotency atau strategi retry untuk mutation agar request/skip tidak terjadi ganda.
- Mekanisme CORS bukan pengganti autentikasi aplikasi native.
- Versi API dan kebijakan kompatibilitas.

Perubahan backend untuk memenuhi kebutuhan APK harus dibuat di workstream Codex, lalu didokumentasikan sebagai kontrak API. Android tidak mengasumsikan endpoint yang belum tersedia.

## Keamanan dan privasi

- Wajib HTTPS/WSS; jangan menerima cleartext pada build release.
- Jangan menyimpan `ADMIN_PASSWORD`, Spotify token/client secret, WAHA key, `INTEGRATION_TOKEN`, atau `.env` di APK.
- Token sesi berumur pendek bila tersedia; simpan aman dan hapus saat logout/unauthorized.
- Jangan log password, token, pesan WhatsApp, atau data sensitif.
- Terapkan timeout, validasi respons, dan batas retry.
- Logout mencabut/menghapus sesi sesuai dukungan backend.
- Pisahkan konfigurasi development dan production; release tidak boleh menunjuk dev tanpa sengaja.

## Playback, Spotify, dan batas platform

Dokumentasi project menyebut audio berasal dari Spotify Web Playback SDK di browser; browser player harus aktif. Maka:

- APK MVP tidak boleh menampilkan klaim bahwa ia sendiri memutar audio.
- Status player harus menjelaskan browser/player aktif atau tidak aktif, sesuai data API.
- Tombol kontrol hanya ditampilkan jika server menyediakan operasi yang sah dan player siap.
- Bila kebutuhan produk berubah menjadi playback native, lakukan evaluasi SDK, hak penggunaan, kebijakan Spotify, perangkat sasaran, dan proof of concept terpisah sebelum desain ulang.
- EQ tetap di luar cakupan APK karena audio SDK saat ini tidak dapat diakses untuk pemrosesan. Lihat `../concepts/equalizer-audio-pipeline.md`.

## Tahapan implementasi

### Tahap 0 — Kontrak dan kesiapan

- Inventaris endpoint yang dipakai web dan cek kesesuaiannya untuk native client.
- Sepakati autentikasi, WebSocket, error model, idempotency, environment URL.
- Tetapkan `minSdk`, target Android, application ID, signing, dan distribusi internal.

### Tahap 1 — APK MVP

- Buat project Android Kotlin/Compose terpisah di repo atau folder yang disepakati.
- Bangun API client, model, auth/session, dashboard, detail ruang, antrean.
- Tambahkan realtime/fallback dan operasi yang telah tersedia.
- Terapkan tema, aksesibilitas, lifecycle, konfigurasi responsif, serta status koneksi.

### Tahap 2 — Hardening

- Unit test ViewModel/repository dan kontrak serialisasi.
- Uji integrasi dengan backend development.
- Uji login/expiry/logout, role enforcement, reconnect WebSocket, duplicate mutation, rotasi/proses mati, jaringan lambat.
- Jalankan lint, unit test, dan build release; periksa APK tanpa secret.

### Tahap 3 — Distribusi

- Internal APK/AAB signed melalui jalur aman.
- Backend production tetap di-host terpisah.
- Siapkan kebijakan privasi dan deklarasi Play yang sesuai pengumpulan data nyata.

## Kriteria penerimaan MVP

- APK terpasang dan login melalui HTTPS ke backend development.
- Pengguna hanya melihat ruang yang diizinkan server.
- Antrean konsisten dengan web setelah refresh/reconnect.
- Mutation tidak terkirim ulang otomatis dengan risiko menggandakan tindakan.
- Kontrol yang tidak diizinkan ditolak server walau dipanggil langsung.
- Tidak ada rahasia server/Spotify/WAHA dalam source atau artefak APK.
- UI menyatakan batas playback browser dengan benar.
- Build, lint, dan test Android lulus; backend test tetap dijalankan di workstream terkait.

## Risiko dan keputusan terbuka

- API web saat ini mungkin memakai cookie/session browser; native auth/token contract perlu dipastikan.
- Detail endpoint dan event WebSocket perlu diekstrak dari backend sebelum implementasi.
- Web Playback SDK dan autoplay memiliki batas browser/perangkat.
- Nama package, `minSdk`, signing key, distribusi, dan strategi multi-environment belum diputuskan.
- Perlu pastikan apakah APK MVP hanya operator/admin, atau juga anggota yang membuat request.

## Referensi project

- `../concepts/equalizer-audio-pipeline.md` — batas EQ dan sumber audio.
- `../../README.md` — domain, backend, ruang, role, Spotify, WhatsApp, dan lingkungan development. Nilai live wajib dibaca dari konfigurasi lokal; jangan menyalin rahasia ke dokumentasi atau APK.
