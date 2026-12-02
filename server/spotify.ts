import { createHash } from 'node:crypto';
import type { Config } from './config.ts';
import { AppError, type Track } from './types.ts';
import { Store } from './database.ts';
import { decrypt, encrypt } from './crypto.ts';
type Tokens = { access_token: string; refresh_token: string; expiresAt: number; scope: string };
export const scopes = 'streaming user-read-email user-read-private user-read-playback-state user-modify-playback-state playlist-read-private playlist-read-collaborative';
export function spotifyReference(input: string): { type: 'track' | 'album' | 'playlist'; id: string } | null {
  const value = input.trim().replace(/^<|>$/g, '');
  const uri = value.match(/^spotify:(track|album|playlist):([A-Za-z0-9]{22})$/);
  if (uri) return { type: uri[1] as 'track' | 'album' | 'playlist', id: uri[2] };
  try { const url = new URL(value); if (url.protocol !== 'https:' || url.hostname !== 'open.spotify.com') return null; const match = url.pathname.match(/^\/(?:intl-[a-z]+\/)?(track|album|playlist)\/([A-Za-z0-9]{22})\/?$/); return match ? { type: match[1] as 'track' | 'album' | 'playlist', id: match[2] } : null; } catch { return null; }
}
export function toTrack(track: any, album?: any): Track { return { uri: track.uri, title: track.name, artist: (track.artists || []).map((a: any) => a.name).join(', '), album: track.album?.name || album?.name || '', image: track.album?.images?.[0]?.url || album?.images?.[0]?.url || '', durationMs: track.duration_ms || 0, url: track.external_urls?.spotify || `https://open.spotify.com/track/${track.id}` }; }
export class Spotify {
  config: Config; store: Store; refreshPromise: Promise<string> | null = null;
  private retired = false;
  constructor(config: Config, store: Store) { this.config = config; this.store = store; }
  get connected() { return !this.retired && !!this.store.get<string>('spotifyTokens'); }
  retire() { this.retired = true; }
  private requireActive() {
    if (this.retired) throw new AppError('Ruang sudah dihapus.',403);
  }
  challenge(verifier: string) { return createHash('sha256').update(verifier).digest('base64url'); }
  async exchange(code: string, verifier: string) {
    const tokens = await this.requestTokens({grant_type:'authorization_code',code,code_verifier:verifier,redirect_uri:this.config.origin + '/auth/spotify/callback',client_id:this.config.clientId});
    const profile = await this.request('/me','GET',undefined,tokens.access_token);
    if (!profile || typeof profile.id !== 'string' || !profile.id) throw new AppError('Identitas akun Spotify tidak tersedia.',502);
    return { profile, encryptedTokens: encrypt(tokens,this.config.encryptionKey) };
  }
  private async requestTokens(body: Record<string, string>, old?: Tokens) {
    const response = await fetch('https://accounts.spotify.com/api/token', { method: 'POST', body: new URLSearchParams(body), signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new AppError('Login Spotify gagal. Periksa Client ID, callback URL, dan izin akun.', 502);
    const next = await response.json() as any;
    const refreshToken = next.refresh_token || old?.refresh_token;
    if (typeof next.access_token !== 'string' || typeof refreshToken !== 'string' || !Number.isFinite(next.expires_in)) {
      throw new AppError('Token Spotify tidak valid. Hubungkan ulang akun Spotify.',502);
    }
    return {access_token:next.access_token,refresh_token:refreshToken,expiresAt:Date.now() + next.expires_in * 1000,scope:next.scope || old?.scope || ''} as Tokens;
  }
  private async tokenRequest(body: Record<string, string>) {
    const previous = this.store.get<string>('spotifyTokens');
    const tokens = await this.requestTokens(body,previous ? decrypt<Tokens>(previous,this.config.encryptionKey) : undefined);
    this.requireActive();
    const current = this.store.get<string>('spotifyTokens');
    if (current !== previous) {
      if (!current) throw new AppError('Hubungkan akun Spotify terlebih dahulu.',409);
      return decrypt<Tokens>(current,this.config.encryptionKey).access_token;
    }
    this.store.set('spotifyTokens',encrypt(tokens,this.config.encryptionKey));
    return tokens.access_token;
  }
  async token() {
    this.requireActive();
    const data = this.store.get<string>('spotifyTokens'); if (!data) throw new AppError('Hubungkan akun Spotify terlebih dahulu.', 409);
    const tokens = decrypt<Tokens>(data, this.config.encryptionKey);
    if (tokens.expiresAt > Date.now() + 60000) return tokens.access_token;
    if (!this.refreshPromise) this.refreshPromise = this.tokenRequest({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: this.config.clientId }).finally(() => { this.refreshPromise = null; });
    return this.refreshPromise;
  }
  async api(path: string, method = 'GET', body?: unknown, retried = false): Promise<any> {
    if (!path.startsWith('/') || path.startsWith('//')) throw new AppError('Endpoint Spotify tidak valid.');
    return this.request(path,method,body,await this.token(),method === 'GET' && !retried);
  }
  private async request(path: string, method: string, body: unknown, accessToken: string, retry = false): Promise<any> {
    this.requireActive();
    const response = await fetch('https://api.spotify.com/v1' + path, { method, headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(10000) });
    this.requireActive();
    if (response.status === 401 && retry) {
      const value = this.store.get<string>('spotifyTokens');
      if (value) {
        const tokens = decrypt<Tokens>(value,this.config.encryptionKey);
        if (tokens.access_token === accessToken) {
          tokens.expiresAt = 0;
          this.store.set('spotifyTokens',encrypt(tokens,this.config.encryptionKey));
        }
      }
      return this.api(path,method,body,true);
    }
    if (!response.ok) { if (response.status === 429) { const error = new AppError('Batas request Spotify tercapai. Tunggu sebentar sebelum mencoba lagi.', 429); const retry = Number(response.headers.get('retry-after')); error.retryAfterMs = Number.isFinite(retry) && retry > 0 ? retry * 1000 : 30000; throw error; } if (response.status === 404) throw new AppError('Spotify tidak menemukan perangkat/lagu. Aktifkan player browser ini lalu coba lagi.', 409); if (response.status === 403) throw new AppError('Spotify menolak akses. Pastikan akun Premium dan diizinkan di Developer Dashboard.', 403); throw new AppError(`Spotify sedang tidak tersedia (HTTP ${response.status}). Command tidak diulang otomatis.`, 502); }
    if (response.status === 204) return null;
    const text = await response.text();
    // Playback PUT endpoints return no data. Successful replies may be plain
    // text; SDK telemetry, not this response body, confirms actual playback.
    if (method === 'PUT' && /^\/me\/player(?:\/(?:play|pause|volume|seek|shuffle|repeat))?(?:\?|$)/.test(path)) return null;
    // Some playback commands return HTTP 200 with an empty body.
    if (!text.trim()) return null;
    try { return JSON.parse(text); }
    catch { throw new AppError('Respons Spotify tidak valid. Command tidak diulang otomatis.', 502); }
  }
  async search(query: string): Promise<Track[]> { const data = await this.api('/search?type=track&limit=8&q=' + encodeURIComponent(query)); return (data.tracks?.items || []).filter(Boolean).map((t: any) => toTrack(t)); }
  async previewPlaylist(input: string): Promise<{name:string;tracks:Track[];total:number;truncated:boolean}> {
    const ref=spotifyReference(input);
    if (!ref || ref.type!=='playlist') throw new AppError('Tempel URL playlist Spotify yang valid.',400);
    let metadata:any;
    try { metadata=await this.api(`/playlists/${ref.id}?fields=name%2Cimages`); }
    catch (error) {
      if (error instanceof AppError && error.status===403) throw new AppError('Spotify menolak akses playlist ini (HTTP 403). Pastikan akun Spotify ruang ini dapat membukanya.',403);
      if (error instanceof AppError && error.status===409) throw new AppError('Playlist tidak ditemukan atau tidak dapat diakses akun Spotify ruang ini (HTTP 404).',404);
      throw error;
    }
    const tracks:Track[]=[];
    let offset=0,total=0;
    do {
      let page:any;
      try { page=await this.api(`/playlists/${ref.id}/tracks?limit=50&offset=${offset}`); }
      catch (error) {
        if (error instanceof AppError && error.status===403) throw new AppError('Metadata playlist tersedia, tetapi Spotify menolak daftar lagunya (HTTP 403). Playlist tidak dapat diimpor.',403);
        if (error instanceof AppError && error.status===409) throw new AppError('Daftar lagu playlist tidak ditemukan (HTTP 404). Playlist tidak dapat diimpor.',404);
        throw error;
      }
      if (!page || !Array.isArray(page.items) || !Number.isSafeInteger(page.total) || page.total<0) throw new AppError('Daftar lagu playlist dari Spotify tidak valid.',502);
      total=page.total;
      for (const entry of page.items) {
        const track=entry?.track;
        if (track?.type==='episode' || track?.is_local || track?.is_playable===false || !track?.id || typeof track?.name!=='string' || !/^spotify:track:[A-Za-z0-9]{22}$/.test(track.uri||'')) continue;
        tracks.push(toTrack(track));
      }
      offset+=page.items.length;
      if (!page.items.length && offset<total) throw new AppError('Daftar lagu playlist dari Spotify tidak lengkap.',502);
    } while (offset<total && tracks.length<100);
    if (!tracks.length) throw new AppError('Playlist tidak berisi lagu yang dapat diputar oleh akun Spotify ini.',400);
    return {name:typeof metadata?.name==='string' ? metadata.name : 'Playlist Spotify',tracks:tracks.slice(0,100),total,truncated:offset<total || tracks.length>100};
  }
  async resolveTrackReferences(inputs: string[]): Promise<Track[]> {
    const ids = inputs.map(input => {
      const ref = spotifyReference(input);
      if (!ref || ref.type !== 'track') throw new AppError('Musik otomatis hanya menerima tautan atau URI track Spotify.',400);
      return ref.id;
    });
    const resolved: Track[] = [];
    // Spotify may permit an individual track while denying the batch /tracks endpoint.
    // Keep concurrency bounded so an imported list does not burst API rate limits.
    for (let offset = 0; offset < ids.length; offset += 4) {
      const group = ids.slice(offset,offset+4);
      const result = await Promise.all(group.map(id => this.api('/tracks/' + id)));
      if (result.some((track:any,index:number) => !track || track.id !== group[index] || track.is_playable === false || track.is_local || typeof track.name !== 'string')) throw new AppError('Ada lagu Spotify yang tidak tersedia. Periksa daftar musik otomatis.',400);
      resolved.push(...result.map((track:any) => toTrack(track)));
    }
    return resolved;
  }
  async resolve(input: string): Promise<Track[]> {
    const ref = spotifyReference(input);
    if (ref && ref.type !== 'track') throw new AppError('Untuk sementara hanya request satu lagu yang diizinkan. Kirim URL track Spotify atau judul lagu dan artis.', 400);
    if (/\bplaylist\b/i.test(input) && !/^(https?:|spotify:)/i.test(input.trim())) throw new AppError('Untuk sementara request album dan playlist dinonaktifkan. Kirim satu judul lagu dan artis.', 400);
    if (!ref) { if (/^(?:https?:|spotify:)/i.test(input.trim())) throw new AppError('Gunakan URL track dari open.spotify.com.'); const tracks = await this.search(input); if (!tracks.length) throw new AppError('Lagu tidak ditemukan. Coba judul dan nama artis.'); return [tracks[0]]; }
    const t = await this.api(`/tracks/${ref.id}`);
    if (t.is_playable === false || t.is_local) throw new AppError('Lagu tidak tersedia untuk akun ini.');
    return [toTrack(t)];
  }
}
