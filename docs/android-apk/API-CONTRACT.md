# Ruang Musik — kontrak backend untuk Android

Status: audit implementasi branch `maskhar-dev`, 6 Desember 2026. Dokumen ini menjelaskan API yang ada; bukan janji bahwa endpoint baru sudah tersedia. Backend tetap sumber kebenaran bersama website dan APK.

## Ringkasan keputusan

- Base URL dev: `https://dev-ruangmusic.carubra.com`. Production terpisah: `https://ruangmusic.carubra.com`.
- REST memakai JSON, kecuali upload dokumen admin. HTTPS wajib; WebSocket memakai WSS.
- API saat ini belum memiliki prefix versi (`/api/v1`) dan belum mempunyai spesifikasi OpenAPI.
- Autentikasi saat ini memakai cookie sesi `carubra_session`, bukan Bearer token. Cookie dibuat saat `POST /api/login`, `HttpOnly`, `SameSite=Lax`, masa berlaku browser 7 hari, dan `Secure` bila deployment HTTPS. Tidak ada endpoint refresh.
- Permintaan `POST`/`PUT`/`PATCH`/`DELETE` di bawah `/api` harus membawa `Origin` yang sama persis dengan origin deployment. Native client perlu mengirim `Origin: https://dev-ruangmusic.carubra.com` atau origin production yang sesuai. Ini aturan backend, bukan CORS.
- Semua endpoint ruang memakai `X-Room-Id`. Jika header tidak ada, server memakai `default`; APK sebaiknya selalu mengirim ID ruang eksplisit.
- Server mengotorisasi ulang setiap request. Role UI bukan kontrol keamanan.
- APK tahap pertama adalah remote control/dashboard. Audio tetap keluar dari browser player yang memakai Spotify Web Playback SDK. Jangan memanggil `/api/player/claim` dari APK untuk berpura-pura menjadi pemutar.

## Autentikasi native saat ini

Login:

```http
POST /api/login
Origin: https://dev-ruangmusic.carubra.com
Content-Type: application/json

{"email":"operator@example.com","password":"..."}
```

`email` boleh dihilangkan untuk akun utama lama. Respons sukses berisi `{ "ok": true, "user": { "id", "email", "name", "admin" } }`; kredensial sesi datang di header `Set-Cookie`, bukan JSON. Login dibatasi 12 percobaan per 15 menit per IP. Jangan retry password otomatis.

Untuk native, gunakan OkHttp `CookieJar` terisolasi per akun/environment dan penyimpanan terenkripsi Android Keystore-backed. Jangan menyimpan password setelah login. `HttpOnly` mencegah JavaScript web membaca cookie, tetapi native HTTP client tetap harus mengelola cookie dari `Set-Cookie`. Sertakan cookie pada REST dan handshake WSS. Jangan tulis cookie ke log.

`GET /api/session` mengembalikan `{ authenticated, user, rooms, appName, origin }`. Jika sesi tidak valid, `authenticated=false`; endpoint terproteksi mengembalikan `401 {"error":"Masuk terlebih dahulu."}`. Logout memakai `POST /api/logout`, mencabut sesi server, melepas player milik sesi, dan menghapus cookie. Tidak ada refresh token: saat sesi kedaluwarsa, tampilkan login lagi.

**Catatan keamanan:** native client dapat mengirim header `Origin`, tetapi header itu bukan bukti identitas. Keamanan tetap cookie sesi, HTTPS, pemeriksaan role, dan validasi server. Jangan menambahkan rahasia aplikasi sebagai pengganti autentikasi.

## Identitas ruang dan role

`GET /api/rooms` dan `GET /api/session` hanya mengembalikan ruang yang dapat diakses sesi. Kartu ruang memuat identitas/role ruang serta status ringkas seperti `spotifyConnected`, `playerConnected`, `isPlaying`, `currentTrack`, dan `queuedCount`.

Kirim ID ruang pada `X-Room-Id` untuk endpoint ruang. Endpoint yang memakai `:id` tetap memeriksa akses ke ruang tersebut. Role yang digunakan:

| Operasi | owner | operator | member |
| --- | --- | --- | --- |
| Lihat ruang/status, cari dan tambah request | Ya | Ya | Ya |
| Hapus request menunggu, kosongkan antrean | Ya | Ya | Tidak |
| Play, pause, next, stop, volume | Ya | Ya | Tidak |
| Hubungkan Spotify / klaim player | Ya | Ya | Tidak |
| Pengaturan owner, user admin, provisioning | Sesuai endpoint khusus | Tidak | Tidak |

Sebagian pengaturan admin/provisioning/WhatsApp tidak termasuk MVP native. Integrasikan hanya setelah kebutuhan layar dan endpointnya diputuskan.

## API MVP yang tersedia

Semua contoh selain login/logout memerlukan cookie sesi dan `X-Room-Id` bila ruangnya bukan `default`. Semua respons error JSON memakai bentuk `{ "error": "pesan" }`; status umum: `400` input invalid, `401` sesi tidak valid, `403` role/akses ditolak, `404` resource tidak ditemukan, `409` state konflik/player belum siap, `429` rate limit, `500` kegagalan server. Jangan mengulang mutasi otomatis berdasarkan status saja.

| Method dan path | Hak akses | Input utama | Hasil |
| --- | --- | --- | --- |
| `GET /api/session` | Publik/sesi | — | Sesi, user, daftar ruang; untuk bootstrap |
| `POST /api/login` | Publik, rate limited | `{email?, password}` | `{ok,user}` + cookie sesi |
| `POST /api/logout` | Sesi | — | `{ok:true}`, sesi dicabut |
| `GET /api/rooms` | Sesi | — | `{rooms:[...]}` sesuai akses user |
| `GET /api/state` | Sesi + akses ruang | `X-Room-Id` | Snapshot player, request, antrean, riwayat, status integrasi |
| `GET /api/search?q=...` | Sesi + akses ruang | query `q` 2–200 karakter | `{tracks:[Track...]}` |
| `POST /api/requests` | Sesi + akses ruang | `{input:string}` | `201 {added:number}`; input judul/artis atau URL track; album/playlist ditolak |
| `DELETE /api/requests/:id` | owner/operator | ID request | `{ok:true}`; hanya request menunggu yang bisa dihapus |
| `POST /api/queue/clear` | owner/operator | `{}` | `{cleared:number}`; hanya request menunggu, lagu aktif tidak dihentikan |
| `POST /api/player/play` | owner/operator | `{}` | `{ok:true}`; lanjutkan antrean/player yang sedang dijeda |
| `POST /api/player/pause` | owner/operator | `{}` | `{ok:true}` |
| `POST /api/player/next` | owner/operator | `{}` | `{ok:true}`; melewati item aktif sesuai state queue |
| `POST /api/player/stop` | owner/operator | `{}` | `{ok:true}`; stop queue sesuai aturan server |
| `POST /api/player/volume` | owner/operator | `{volume:0..100 integer}` | `{ok:true}`; dikirim ke browser player aktif |

### Model `Track` dan request

```json
{
  "uri": "spotify:track:...",
  "title": "Judul",
  "artist": "Artis",
  "album": "Album",
  "image": "https://...",
  "durationMs": 185000,
  "url": "https://open.spotify.com/track/..."
}
```

Request publik juga berisi `id`, `requester`, `source` (`web` atau `whatsapp`), `status`, `createdAt`, `startedAt`, `positionMs`, dan `error`. ID WhatsApp/pengirim mentah (`senderId`, `messageId`, `groupId`) sengaja tidak dikirim ke client publik.

### Snapshot `GET /api/state` dan event realtime

Snapshot memiliki `roomId`, `current`, `autoplayCurrent`, `queue`, `history`, `playback`, `spotifyPlayback`, `notificationsFailed`, `spotifyConnected`, `spotifyConfigured`, `whatsappConfigured`, `callbackUrl`, `origin`. `queue` adalah antrean request aplikasi; `spotifyPlayback.queue` adalah observasi konteks Spotify dan bukan antrean aplikasi yang boleh dimutasi APK.

Status utama request: `queued`, `starting`, `playing`, `completed`, `skipped`, `cancelled`, `failed`, `interrupted`.

## WebSocket ruang

URL: `wss://<host>/ws?roomId=<roomId>`. Handshake memerlukan cookie `carubra_session` valid dan header `Origin` sama dengan origin deployment. Server menolak koneksi tanpa sesi/akses. Server mengirim berurutan:

```json
{"type":"hello","connectionId":"<uuid>"}
{"type":"snapshot","data":{...}}
```

Event server berikutnya: `snapshot` (seluruh snapshot), `volume` (`{volume}` untuk sinkronisasi player web), `player_released`, dan `room_deleted`. Server mengirim ping periodik; client harus merespons ping melalui implementasi WebSocket standar. Reconnect perlu exponential backoff dengan batas maksimum, kemudian ambil ulang `GET /api/state` karena event tidak diputar ulang dan tidak ada cursor/resume token.

WebSocket yang sama memiliki pesan masuk khusus browser player (`telemetry`, `player_error`, `volume_result`). Itu bukan kontrak kontrol APK dan tidak memberi APK hak untuk mengaku sebagai audio player. Jangan kirim heartbeat/telemetry buatan dari Android.

## Semantik mutasi dan retry

Backend saat ini **belum mendukung `Idempotency-Key`**. `POST /api/requests` dapat membuat request duplikat bila dikirim ulang setelah timeout; `POST /api/player/next` dapat melewati lebih dari satu lagu bila di-retry; play/pause bersifat perintah state tetapi hasil timeout tetap ambigu. Karena itu:

1. Jangan auto-retry mutasi yang hasilnya timeout/putus koneksi.
2. Tampilkan status “hasil belum diketahui” dan refresh `GET /api/state` sebelum user memilih ulang.
3. Untuk request, cek antrean/riwayat dan minta konfirmasi sebelum mengirim ulang; tidak ada client request ID saat ini.
4. Untuk `next`, jangan kirim ulang otomatis. Baca snapshot baru dan biarkan operator memutuskan.

Sebelum rilis native publik, direkomendasikan menambahkan `Idempotency-Key` untuk `POST /api/requests` dan command player berbasis receipt tersimpan per user/room, lalu kontrak diuji server-side. Ini perubahan backend berikutnya, belum tersedia sekarang.

## Belum tersedia / jangan diasumsikan

- Tidak ada `/api/v1`, OpenAPI, Bearer access token, refresh token, pagination, mutation idempotency, atau replay/cursor WebSocket.
- Tidak ada endpoint player Android untuk audio Spotify native. Player claim saat ini mengikat koneksi WebSocket browser dan Spotify SDK device ID.
- `POST /api/requests` hanya menerima satu track; playlist/album tidak didukung di jalur request.
- CORS tidak mengautentikasi client. API mengandalkan sesi dan pemeriksaan `Origin` untuk mutasi.
- Jangan masukkan `ADMIN_PASSWORD`, Spotify Client Secret/token, WAHA credential, integration token, atau file `.env` ke APK.

## Urutan integrasi APK yang disarankan

1. Android Studio membuat API client dev-only dengan HTTPS base URL, CookieJar aman, header `Origin`, `X-Room-Id`, timeout, dan redaction log.
2. Implementasi login → `GET /api/session` → daftar ruang → `GET /api/state`.
3. Tambah WebSocket snapshot, reconnect/backoff, dan refresh state setelah reconnect.
4. Implementasi search/request dan kontrol owner/operator. Matikan retry otomatis untuk mutasi.
5. Uji sesi kedaluwarsa, akses silang ruang, role member, jaringan putus setelah submit, reconnect socket, dan status player browser tidak aktif.
6. Baru setelah kontrak stabil, pertimbangkan versi API, OpenAPI, refresh-token native, dan idempotency keys.

**Base URL production tidak boleh menjadi default build debug.** Gunakan flavor/build config terpisah untuk dev dan production; jangan mengubah domain aktif sebagai efek samping build.

## Prasyarat website untuk Android TWA

Website development menyediakan Digital Asset Links di `https://dev-ruangmusic.carubra.com/.well-known/assetlinks.json` untuk package `com.carubra.ruangmusik` dan sertifikat debug SHA-256 `34:28:08:57:EC:96:AB:27:3E:E6:D9:F9:74:D6:F0:74:C1:8A:89:30:30:46:D6:5E:7D:4F:21:83:A2:C2:1B:2C`. Android launcher TWA harus membuka `https://dev-ruangmusic.carubra.com/?app=player`; URL dapat menambahkan `&room=<roomId>` untuk memilih ruang tertentu. Tanpa room ID, website memilih ruang terakhir yang diizinkan akun.

Asset link ini hanya mengotorisasi debug certificate pada domain dev. Sebelum rilis, tambahkan fingerprint sertifikat release yang benar (atau Play App Signing fingerprint bila didistribusikan melalui Play) dan buat hubungan terpisah pada domain production. Player route adalah tampilan website, bukan jaminan Spotify SDK bisa memutar audio di setiap perangkat/browser.
