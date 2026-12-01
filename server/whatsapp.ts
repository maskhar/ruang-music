import type { Queue } from './queue.ts';
import type { Spotify } from './spotify.ts';
import type { Store } from './database.ts';
import { AppError } from './types.ts';

const protectedControls = new Set(['next','skip','stop','pause','volume','vol']);

export async function whatsappCommand(text: string, person: Parameters<Store['add']>[1], deps: {
  queue: Queue; spotify: Spotify; store: Store; roomName: string; roomUrl: string; volume: (value: number) => void;
  authorizeControl: () => Promise<void>;
}) {
  const { queue, spotify, store } = deps;
  const match = text.match(/^\/(\S+)(?:\s+([\s\S]*))?$/);
  const command = match?.[1]?.toLowerCase() || 'help';
  if (protectedControls.has(command)) await deps.authorizeControl();
  const arg = (match?.[2]?.trim() || '').replace(/^<(.+)>$/, '$1').replace(/^\[[^\]]*\]\((https:\/\/open\.spotify\.com\/[^)]+)\)$/, '$1');
  if (command === 'playlist') throw new AppError('Request playlist sementara dinonaktifkan. Gunakan /play judul artis atau URL track.');
  if ((['play', 'queue', 'antri'].includes(command) && arg && !(['queue', 'antri'].includes(command) && /^(list|next|lihat|cek)$/i.test(arg)))) {
    const tracks = await spotify.resolve(arg);
    const added = await queue.enqueue(tracks, person);
    return `${added.length} request diterima di antrean aplikasi.\n${tracks[0].title} — ${tracks[0].artist}\n${tracks[0].url}\n${queue.playback.connected ? 'Lagu dikirim satu per satu sesuai giliran.' : 'Menunggu browser player diaktifkan.'} Kamu akan di-mention saat request mulai diputar.`;
  }
  if (['queue', 'antrean', 'antrian', 'queues'].includes(command)) {
    const rows = store.list('queued', 10), active = queue.current(), auto=queue.autoplayTrack();
    return `*Antrean — ${deps.roomName}*\n` + (active ? `${active.status === 'starting' ? 'Menyiapkan' : queue.playback.paused ? 'Dijeda' : 'Sedang diputar'}: ${active.title} — ${active.artist}\n\n` : auto ? `Musik otomatis: ${auto.title} — ${auto.artist}\n\n` : '') + (rows.length ? rows.map((r, i) => `${i + 1}. ${r.title} — ${r.artist} (${r.requester})`).join('\n') : 'Tidak ada request menunggu.') + '\n\nMusik otomatis bukan request. Request baru menunggu lagu otomatis selesai.';
  }
  if (['clearqueue', 'clear', 'kosongkan'].includes(command)) return `${await queue.clear()} request menunggu dibatalkan. Lagu aktif tidak dihentikan.`;
  if (command === 'stop') return `Playback dihentikan; ${await queue.stop()} request menunggu dibatalkan.`;
  if (command === 'pause') { await queue.pause(); return 'Playback dijeda; request menunggu tetap tersimpan.'; }
  if (['next', 'skip'].includes(command)) { await queue.next(); const next=queue.current()||queue.autoplayTrack(); return next ? `Menyiapkan${queue.autoplayTrack()?' musik otomatis':''}: ${next.title} — ${next.artist}` : 'Tidak ada request berikutnya. Playback dihentikan.'; }
  if (['resume', 'play'].includes(command) && !arg) {
    if (!queue.current() && !store.list('queued', 1).length) { const autoplay=store.get<{enabled:boolean;paused:boolean}>('autoplay'); if(autoplay?.enabled&&autoplay.paused){await deps.authorizeControl();await queue.setAutoplayPaused(false);return 'Musik otomatis dilanjutkan. Request berikutnya diputar setelah lagu otomatis selesai.';} return 'Antrean aplikasi kosong. Tambahkan lagu dengan /play judul artis.'; }
    await queue.resume(); return 'Permintaan putar diterima player. Notifikasi dikirim setelah playback terkonfirmasi.';
  }
  if (['vol', 'volume'].includes(command)) { if (!/^\d{1,3}$/.test(arg) || Number(arg) > 100) throw new AppError('Volume harus 0–100. Contoh: /vol 10'); deps.volume(Number(arg)); return `Permintaan volume ${Number(arg)}% dikirim ke browser player. Dukungan volume bergantung perangkat.`; }
  if (['now', 'np', 'status'].includes(command)) { const active = queue.current(),auto=queue.autoplayTrack(); return active ? `${active.status === 'starting' ? 'Menyiapkan' : queue.playback.paused ? 'Dijeda' : 'Sedang diputar'}: *${active.title} — ${active.artist}*\nRequest: ${active.requester}\n${active.url}` : auto ? `Musik otomatis${queue.playback.paused?' dijeda':''}: *${auto.title} — ${auto.artist}*\n${auto.url}` : 'Belum ada request aplikasi yang diputar.'; }
  if (['cari', 'search'].includes(command)) { if (!arg) throw new AppError('Contoh: /cari judul artis'); const tracks = await spotify.search(arg); return tracks.length ? tracks.map((t, i) => `${i + 1}. ${t.title} — ${t.artist}\n${t.url}`).join('\n\n') : 'Lagu tidak ditemukan.'; }
  if (['recent', 'riwayat'].includes(command)) { const rows = store.list(undefined, 10); return rows.length ? '*Riwayat request*\n' + rows.map((r, i) => `${i + 1}. ${r.title} — ${r.artist} (${r.status})`).join('\n') : 'Belum ada riwayat request.'; }
return `*Ruang Musik — ${deps.roomName}*\n` + '/play judul artis atau URL track — request satu lagu ke antrean aplikasi\n/queue — request menunggu\n/clearqueue — hapus semua request menunggu\n/now | /cari judul artis | /recent\n/resume — lanjutkan antrean atau musik otomatis\n\nAlbum dan playlist sementara tidak tersedia. Musik otomatis bukan request dan dapat diatur dari dashboard.\n\n*Khusus daftar izin WhatsApp*\n/next atau /skip — lewati lagu\n/stop — hentikan player, kosongkan request menunggu, dan tahan musik otomatis\n/pause — jeda lagu\n/volume atau /vol 0–100 — volume browser\n\nAktifkan satu browser sebagai player: ' + deps.roomUrl;
}
