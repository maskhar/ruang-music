import type { PublicRequest } from '../server/types';
import './history-insights.css';

export function HistoryInsights({ history }: { history: PublicRequest[] }) {
  if (!history.length) return null;
  const played = history.filter(request => request.status === 'completed' || request.status === 'skipped');
  const completed = history.filter(request => request.status === 'completed').length;
  const uniqueRequesters = new Set(played.map(request => request.requester.trim().toLocaleLowerCase('id')).filter(Boolean)).size;
  const counts = new Map<string, { title: string; artist: string; count: number }>();
  for (const request of played) {
    const key = request.uri || `${request.title.toLocaleLowerCase('id')}|${request.artist.toLocaleLowerCase('id')}`;
    const entry = counts.get(key);
    if (entry) entry.count++;
    else counts.set(key, { title: request.title, artist: request.artist, count: 1 });
  }
  const mostPlayed = [...counts.values()].sort((a, b) => b.count - a.count)[0];
  return <section className="history-insights" aria-label="Ringkasan riwayat request">
    <p>Ringkasan dari {history.length} request terakhir yang tersedia; bukan statistik sepanjang waktu.</p>
    <div className="history-insights-grid">
      <div><strong>{completed}</strong><span>Lagu selesai</span></div>
      <div><strong>{uniqueRequesters}</strong><span>Peminta lagu diputar</span></div>
      <div><strong>{mostPlayed ? `${mostPlayed.count}×` : '—'}</strong><span>{mostPlayed ? `Terbanyak: ${mostPlayed.title} — ${mostPlayed.artist}` : 'Belum ada lagu diputar'}</span></div>
    </div>
  </section>;
}
