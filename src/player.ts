import { api } from './api';
declare global { interface Window { Spotify?: any; onSpotifyWebPlaybackSDKReady?: () => void; } }
let sdkPromise: Promise<void> | null = null;
function loadSDK() {
  if (window.Spotify) return Promise.resolve();
  if (!sdkPromise) sdkPromise = new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => { sdkPromise = null; reject(new Error('SDK Spotify belum termuat. Periksa koneksi atau pemblokir browser.')); }, 20000);
    window.onSpotifyWebPlaybackSDKReady = () => { clearTimeout(timeout); resolve(); };
    const script = document.createElement('script'); script.src = 'https://sdk.scdn.co/spotify-player.js'; script.async = true; script.onerror = () => { clearTimeout(timeout); sdkPromise = null; reject(new Error('SDK Spotify gagal dimuat.')); }; document.head.append(script);
  }); return sdkPromise;
}
export class BrowserPlayer {
  instance: any = null; timer: ReturnType<typeof setInterval> | null = null; deviceId = ''; claimed = false; startedDuringActivation = false;
  socket: () => WebSocket | null; connection: () => string; onError: (message: string) => void;
  private disposed = false;
  private storageKey: string;
  constructor(socket: () => WebSocket | null, connection: () => string, onError: (message: string) => void, private roomId = 'default', userId?: string) {
    this.socket = socket;
    this.connection = connection;
    this.onError = message => { if (!this.disposed) onError(message); };
    this.storageKey = userId ? `carubra-player:${userId}:${roomId}` : 'carubra-player';
  }
  remember(playing?: boolean) { try { const previous = JSON.parse(sessionStorage.getItem(this.storageKey) || '{}'); sessionStorage.setItem(this.storageKey, JSON.stringify({ active: true, playing: playing ?? previous.playing ?? false })); } catch { /* Storage may be unavailable in private browsers. */ } }
  private activating: Promise<void> | null = null;
  private readyEvents = 0;
  async restore() { let saved: { active?: boolean; playing?: boolean }; try { saved = JSON.parse(sessionStorage.getItem(this.storageKey) || '{}'); } catch { return; } if (!saved.active || this.disposed || !this.connection()) return; await this.activate(); if (!this.disposed && saved.playing && !this.startedDuringActivation) { await api('/api/player/play', 'POST', {}, this.roomId); this.remember(true); } }
  send(data: unknown) { const socket = this.socket(); if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(data)); }
  async activate(takeover = false) {
    if (this.activating) return this.activating;
    const activation = this.activatePlayer(takeover);
    this.activating = activation;
    try { await activation; } finally { if (this.activating === activation) this.activating = null; }
  }
  private async activatePlayer(takeover = false) {
    if (!window.isSecureContext) throw new Error('Player memerlukan koneksi HTTPS.');
    await loadSDK();
    if (this.disposed) return;
    if (!this.connection()) throw new Error('Koneksi realtime belum siap. Tunggu sebentar.');
    if (!this.instance) {
      this.instance = new window.Spotify.Player({ name: 'Ruang Musik · Carubra', volume: 0.7, getOAuthToken: (callback: (token: string) => void) => { if (!this.disposed) void api('/api/spotify/token','GET',undefined,this.roomId).then(data => { if (!this.disposed) callback(data.accessToken); }).catch(error => this.onError(error.message)); } });
      for (const event of ['initialization_error', 'authentication_error', 'account_error', 'playback_error']) this.instance.addListener(event, ({ message }: { message: string }) => { this.onError(message); this.send({ type: 'player_error', message }); });
      this.instance.addListener('autoplay_failed', () => { const message = 'Browser meminta sentuhan. Tekan Aktifkan audio, lalu Putar.'; this.onError(message); this.send({ type: 'player_error', message, needsGesture: true }); });
      this.instance.addListener('not_ready', () => { this.claimed = false; this.onError('Player Spotify terputus. Aktifkan kembali.'); });
      this.instance.addListener('player_state_changed', (state: any) => this.telemetry(state));
      const ready = new Promise<string>((resolve, reject) => { const timer = setTimeout(() => reject(new Error('Perangkat browser belum siap. Periksa Premium, DRM, dan izin akun Spotify.')), 20000); this.instance.addListener('ready', ({ device_id }: { device_id: string }) => { clearTimeout(timer); this.deviceId = device_id; this.readyEvents += 1; resolve(device_id); if (this.readyEvents > 1 && !this.claimed && !this.disposed) void this.restore().catch(error => this.onError('Pemulihan player gagal: ' + error.message)); }); });
      // Call on the user's click; subsequent reactivation also calls this directly.
      this.instance.activateElement();
      const connected = await this.instance.connect(); if (!connected) throw new Error('Browser tidak dapat terhubung ke Spotify.'); await ready;
    } else this.instance.activateElement();
    if (this.disposed) return;
    const connectionId = this.connection();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(connectionId)) throw new Error('Koneksi realtime belum siap atau tidak valid. Tunggu status realtime terhubung lalu aktifkan ulang player.');
    if (!this.deviceId) throw new Error('Spotify belum memberikan ID perangkat audio. Aktifkan ulang player.');
    const claim = await api('/api/player/claim', 'POST', { connectionId, deviceId: this.deviceId, takeover }, this.roomId);
    if (this.disposed) return;
    this.startedDuringActivation = claim.started === true; this.claimed = true; this.remember();
    if (this.timer) clearInterval(this.timer); this.timer = setInterval(() => { void this.instance?.getCurrentState().then((s: any) => this.telemetry(s)).catch(() => {}); }, 3000);
    const state = await this.instance.getCurrentState(); this.telemetry(state);
  }
  telemetry(state: any) { if (!this.claimed) return; if (!state) { this.send({type:'telemetry',data:{uri:'',paused:true,positionMs:0,durationMs:0}}); return; } this.remember(!state.paused); this.send({ type: 'telemetry', data: { uri: state.track_window?.current_track?.uri || '', paused: !!state.paused, positionMs: state.position || 0, durationMs: state.duration || 0 } }); }
  async volume(volume: number) { try { if (!this.instance || !this.claimed) throw new Error('Player tidak aktif.'); await this.instance.setVolume(volume / 100); const actual = await this.instance.getVolume(); if (Math.abs(actual - volume / 100) > 0.08) throw new Error('Kontrol volume tidak didukung browser ini.'); this.send({ type: 'volume_result', ok: true }); } catch { this.send({ type: 'volume_result', ok: false }); this.onError('Browser menolak volume. Gunakan tombol volume Android.'); } }
  async wakeAudio() { if (this.instance) this.instance.activateElement(); }
  async release() { this.forget(); if (this.claimed && this.connection()) await api('/api/player/release', 'POST', { connectionId: this.connection() }, this.roomId); this.disconnect(); }
  forget() { try { sessionStorage.removeItem(this.storageKey); } catch { /* Optional storage. */ } }
  dispose() { this.disposed = true; this.disconnect(); }
  disconnect() { this.claimed = false; if (this.timer) clearInterval(this.timer); this.timer = null; this.instance?.disconnect(); this.instance = null; }
}
