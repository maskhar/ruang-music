# Konsep: Equalizer per Ruang

Status: **konsep — belum diimplementasikan**  
Lingkungan pembahasan: Ruang Musik development (`maskhar-dev`)  
Keputusan penting: fitur EQ dashboard baru boleh dibangun setelah sumber audio dan jalur pemrosesannya sah serta secara teknis dapat diakses aplikasi.

## Tujuan

Memberi Owner/Operator pilihan karakter suara untuk output audio tiap ruang. Pengguna menginginkan kontrol sederhana **Low/Bass, Mid, High/Treble**, sekaligus grafik **5-band** dan **10-band**. Ketiga bentuk kontrol harus mengubah satu kurva EQ yang sama, bukan menumpuk tiga efek terpisah.

## Batas kondisi sekarang

Player saat ini memakai Spotify Web Playback SDK (`src/player.ts`). SDK mengelola output audio secara internal dan aplikasi hanya mengendalikan playback serta volume perangkat melalui `setVolume()`. Aplikasi tidak menerima node atau stream audio Spotify yang bisa disambungkan ke Web Audio API.

Karena itu, menambahkan slider EQ sekarang hanya akan menyimpan/menampilkan angka dan **tidak mengubah suara Spotify**. Jangan tampilkan kontrol seolah-olah sedang memproses audio.

Pilihan untuk penggunaan Spotify saat ini: atur EQ dari Android, speaker, amplifier, atau perangkat output yang memang menyediakan EQ. Pengaturan tersebut berada di luar kendali Ruang Musik.

## Prasyarat sebelum implementasi

1. Pilih penyedia dan mekanisme playback yang memberi hak pemrosesan audio di aplikasi.
2. Verifikasi secara tertulis hak pencarian, streaming, pemrosesan, output publik/komersial, multi-ruang, dan model langganan. Izin pemutaran publik LMKM dan ketentuan penyedia audio adalah pemeriksaan terpisah. Dokumen ini bukan pendapat hukum.
3. Buat proof of concept pada perangkat output sasaran untuk memastikan audio benar-benar melewati pipeline aplikasi, tidak diam/putus, dan dapat diproses dengan latensi yang dapat diterima.
4. Baru setelah prasyarat lolos, putuskan integrasi dan UI produksi.

## Rancangan UX

Tempat: **Pengaturan ruang → Equalizer**. Hanya Owner/Operator yang mengubah konfigurasi.

- Sakelar **EQ aktif** dengan status player: diterapkan, menunggu player, atau sumber audio tidak mendukung.
- Pilihan tampilan: **3-band**, **5-band**, atau **10-band**. Pilihan ini mengubah tingkat detail editor, bukan menambahkan rangkaian EQ lain.
- 3-band: Low/Bass, Mid, High/Treble untuk penyesuaian cepat.
- 5-band dan 10-band: grafik slider frekuensi untuk penyesuaian rinci. Label frekuensi selalu terlihat.
- Preset awal: Flat, Bass Boost, Vocal, Treble. Preset hanya mengisi kurva dan dapat disunting; satu preset aktif dalam satu waktu.
- Tombol Reset/Flat dan indikator bahwa perubahan berlaku pada player audio ruang ini.
- Rentang awal untuk evaluasi teknis: tiap band `-12 dB` sampai `+12 dB`, preamp otomatis/manual yang aman bila clipping muncul. Rentang final harus ditentukan setelah uji dengar.
- Mobile: slider vertikal atau baris yang mudah disentuh; nilai dB ditampilkan sebagai teks, bukan warna saja.

### Cara “mix” tiga bentuk kontrol

“Mix” berarti pengguna boleh mengatur makro Low/Mid/High dan kemudian menyempurnakan band 5/10 tanpa kehilangan setelan. Semua bentuk kontrol merupakan tampilan terhadap **satu kurva kanonis**.

Model yang disarankan untuk prototipe: simpan kurva 10-band sebagai nilai dasar; saat tampilan 3-band dipakai, ubah kelompok Low/Mid/High dan terapkan sebagai offset makro ke band terkait. Saat tampilan 5-band dipakai, tampilkan/ubah ringkasan frekuensi dari kurva tersebut. Perubahan makro dan rinci harus selalu memperbarui nilai tampilan lain. Jangan membuat filter 3-band lalu menambahkan filter 5-band/10-band di atasnya karena gain dapat terakumulasi dan menyebabkan clipping.

Pemetaan frekuensi awal untuk eksperimen (belum keputusan final):

| Tampilan | Frekuensi tengah (Hz) | Kelompok makro |
|---|---|---|
| 5-band | 60, 250, 1k, 4k, 12k | Low, Low/Mid, Mid, High, High |
| 10-band | 31, 62, 125, 250, 500, 1k, 2k, 4k, 8k, 16k | Low, Low, Low, Low/Mid, Mid, Mid, Mid, High, High, High |

Nilai dB dari tampilan satu, lima, dan sepuluh band harus digabung ke satu kurva final, dengan batas gain dan headroom yang mencegah clipping.

## Konsep teknis setelah prasyarat lolos

- Player memegang satu `AudioContext` dan satu graph EQ per player/ruang aktif.
- Penyedia audio harus secara resmi/teknis menyediakan audio node, stream, atau jalur pemrosesan yang didukung. Bila audio tetap berada di internal SDK, implementasi dibatalkan dan UI menjelaskan keterbatasan.
- Gunakan filter biquad (shelf/peaking) atau grafik band sesuai hasil proof of concept. Perubahan parameter dihaluskan singkat agar slider tidak menimbulkan klik/pop.
- Server menyimpan konfigurasi per `roomId`; konfigurasi berisi versi schema, enabled, preset, mode tampilan, makro, nilai band kanonis, dan waktu pembaruan. Jangan menyimpan audio.
- Setiap player aktif mengambil konfigurasi ruang setelah aktivasi/reconnect. Perubahan dari dashboard diteruskan realtime ke player ruang itu. Player yang belum aktif menampilkan “tersimpan, menunggu player”.
- Mode EQ harus bypass ke audio asli saat nonaktif. Kegagalan graph EQ tidak boleh menghentikan musik; tampilkan peringatan dan sediakan bypass.
- Perhatikan browser mobile, izin autoplay, sample rate, latency, CPU/baterai, perubahan ruang, takeover/release player, dan lifecycle `AudioContext`.

## Kriteria penerimaan

- Uji sinyal audio terkontrol membuktikan respons frekuensi Low/Mid/High dan band grafis berubah sesuai konfigurasi.
- Flat/bypass menghasilkan output tanpa EQ tambahan; pergantian mode tidak mengubah kurva secara mendadak.
- Batas gain/headroom mencegah clipping pada sinyal uji; perubahan slider tidak menimbulkan pop yang mengganggu.
- Konfigurasi tersimpan dan terisolasi antar-ruang, pulih setelah reload/reconnect, dan diterapkan hanya ke player ruang yang benar.
- Kontrol bekerja pada Android Chrome dan desktop sasaran; state unsupported/error terlihat jelas dan playback tetap dapat dilanjutkan lewat bypass.
- Hak sumber audio dan penggunaan komersial sudah ditinjau sebelum pilot pelanggan.

## Tahapan nanti

1. Konfirmasi jalur/sumber audio berizin dan perangkat sasaran.
2. Proof of concept audio pipeline tanpa mengubah produksi.
3. Uji DSP, clipping/headroom, latensi, baterai, dan takeover player.
4. Tetapkan schema konfigurasi serta API realtime per ruang.
5. Bangun panel EQ responsif dan tes unit/browser/audio.
6. Pilot terbatas; jangan aktifkan otomatis untuk ruang produksi sampai hasil uji dan hak penggunaan disetujui.

## Belum termasuk

Integrasi sumber audio alternatif, perubahan player Spotify, backend/API/schema, UI runtime, preset final, pengukuran audio formal, pemberian nasihat legal, atau aktivasi di production.
