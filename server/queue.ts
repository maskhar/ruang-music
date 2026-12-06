import { EventEmitter } from 'node:events';
import { Store } from './database.ts';
import { Spotify } from './spotify.ts';
import { AppError, type Playback, type SongRequest, type Telemetry, type Track, type SpotifyPlayback } from './types.ts';
export interface PlayerLease { connectionId: string; deviceId: string; updatedAt: number; }
export interface AutoplayConfig { enabled: boolean; paused: boolean; shuffle: boolean; tracks: Track[]; cursor: number; }
export class Queue extends EventEmitter {
  store: Store; spotify: Pick<Spotify, 'api' | 'connected'>; lease: PlayerLease | null = null;
  playback: Playback = { connected: false, deviceName: 'Belum ada player', paused: true, positionMs: 0, durationMs: 0, updatedAt: 0, volume: 70, error: '', needsGesture: false };
  serial: Promise<unknown> = Promise.resolve(); armed = false; startedAt = 0; lastState: Telemetry | null = null;
  private missingPlayback: { requestId: string; firstAt: number; lastAt: number } | null = null;
  private hold = false;
  private observed: SpotifyPlayback | null = null;
  private autoplayCurrent: Track | null = null;
  private autoplayArmed = false;
  constructor(store: Store, spotify: Pick<Spotify, 'api' | 'connected'>) { super(); this.store = store; this.spotify = spotify; this.hold = store.get<boolean>('queuePaused') === true; }
  run<T>(fn: () => Promise<T>): Promise<T> { const promise = this.serial.then(fn); this.serial = promise.catch(() => {}); return promise; }
  changed() { this.emit('change'); }
  current() { return this.store.active(); }
  autoplayTrack() { return this.autoplayCurrent; }
  private autoplayConfig() { return this.store.get<AutoplayConfig>('autoplay'); }
  private setAutoplayConfig(config: AutoplayConfig) { this.store.set('autoplay', config); }
  private updateAutoplayPaused(paused: boolean) { const config = this.autoplayConfig(); if (config) this.setAutoplayConfig({ ...config, paused }); }
  private nextAutoplayTrack() {
    const config = this.autoplayConfig();
    if (!config?.enabled || config.paused || !config.tracks.length) return null;
    const index = config.shuffle && config.tracks.length > 1
      ? Math.floor(Math.random() * config.tracks.length)
      : Math.max(0, config.cursor) % config.tracks.length;
    const track = config.tracks[index];
    this.setAutoplayConfig({ ...config, cursor: (index + 1) % config.tracks.length });
    return track;
  }
  async refreshAutoplay() { return this.run(async () => { if (!this.autoplayCurrent && !this.current() && !this.hold && !this.externalPlaying() && this.lease && Date.now() - this.lease.updatedAt <= 30000 && (this.store.list('queued', 1).length || this.autoplayConfig()?.enabled)) await this.startNext(); this.changed(); }); }
  async setAutoplayPaused(paused: boolean) { return this.run(async () => { if (!paused && !this.autoplayConfig()?.enabled) throw new AppError('Aktifkan Musik Otomatis dahulu.', 409); this.updateAutoplayPaused(paused); if (!paused) { this.hold = false; this.store.set('queuePaused', false); } if (!paused && this.autoplayCurrent && !this.current() && this.lease && Date.now() - this.lease.updatedAt <= 30000) { this.startedAt = Date.now(); this.autoplayArmed = false; await this.spotify.api('/me/player/play?device_id=' + this.device(), 'PUT', { uris: [this.autoplayCurrent.uri], position_ms: Math.min(this.playback.positionMs, Math.max(0, this.autoplayCurrent.durationMs - 1000)) }); } else if (!paused && !this.autoplayCurrent && !this.current() && !this.externalPlaying() && this.lease && Date.now() - this.lease.updatedAt <= 30000) await this.startNext(); this.changed(); }); }
  device() { if (!this.lease || Date.now() - this.lease.updatedAt > 30000) throw new AppError('Player browser belum aktif. Tekan Aktifkan player pada perangkat yang mengeluarkan suara.', 409); return encodeURIComponent(this.lease.deviceId); }
  externalPlaying() { if (this.lastState && Date.now() - this.playback.updatedAt < 10000) return !!this.lastState.uri && !this.lastState.paused; return !!this.observed?.current && this.observed.deviceId === this.lease?.deviceId && !this.observed.paused && Date.now() - this.observed.observedAt < 30000; }
  async claim(connectionId: string, deviceId: string, takeover = false) {
    return this.run(async () => { if (this.lease && this.lease.connectionId !== connectionId && Date.now() - this.lease.updatedAt < 30000 && !takeover) throw new AppError('Player lain masih aktif. Lepaskan player tersebut atau gunakan Ambil alih.', 409);
      if (this.lease?.connectionId === connectionId && this.lease.deviceId === deviceId) { this.lease.updatedAt = Date.now(); return; }
      await this.spotify.api('/me/player', 'PUT', { device_ids: [deviceId], play: false });
      this.lease = { connectionId, deviceId, updatedAt: Date.now() }; this.armed = false; this.lastState = null;
      this.playback = { ...this.playback, connected: true, deviceName: 'Player browser', paused: true, error: '', needsGesture: false, updatedAt: Date.now() }; this.changed();
      if (this.autoplayCurrent && !this.hold && !this.autoplayConfig()?.paused) {
        await this.spotify.api('/me/player/play?device_id=' + this.device(), 'PUT', { uris: [this.autoplayCurrent.uri], position_ms: Math.min(this.playback.positionMs, Math.max(0, this.autoplayCurrent.durationMs - 1000)) });
        return;
      }
      if (!this.hold && !this.current() && !this.autoplayCurrent && (this.store.list('queued', 1).length || this.autoplayConfig()?.enabled)) await this.startNext();
    });
  }
  release(connectionId: string) { if (this.lease?.connectionId === connectionId) { this.lease = null; this.armed = false; this.autoplayArmed = false; this.playback.connected = false; this.playback.paused = true; this.playback.deviceName = 'Player terputus'; this.changed(); } }
  async enqueue(tracks: Track[], person: Parameters<Store['add']>[1]) {
    return this.run(async () => { if (this.store.list('queued', 1000).length + tracks.length > 500) throw new AppError('Antrean penuh (maksimal 500 request).'); const added = this.store.add(tracks, person); this.changed(); if (!this.hold && !this.playback.error && !this.current() && !this.autoplayCurrent && this.lease && Date.now() - this.lease.updatedAt <= 30000 && !this.externalPlaying()) await this.startNext(); return added; });
  }
  async startNext(force = false) {
    if (this.current() || this.autoplayCurrent) return;
    const next = this.store.list('queued', 1)[0];
    if (!next) {
      if (!force && this.externalPlaying()) return;
      const track = this.autoplayConfig()?.enabled && !this.autoplayConfig()?.paused ? this.nextAutoplayTrack() : null;
      if (track) {
        this.autoplayCurrent = track; this.autoplayArmed = false; this.lastState = null; this.startedAt = Date.now(); this.playback.error = ''; this.playback.needsGesture = false;
        try { await this.spotify.api('/me/player/play?device_id=' + this.device(), 'PUT', { uris: [track.uri] }); }
        catch (error) { this.autoplayCurrent = null; this.playback.error = error instanceof Error ? error.message : 'Musik otomatis gagal diputar.'; const config = this.autoplayConfig(); if (config) this.setAutoplayConfig({ ...config, paused: true }); }
        this.changed(); return;
      }
      this.playback.paused = true; this.playback.positionMs = 0; this.playback.durationMs = 0; this.changed(); return;
    }
    const device = this.device(); next.status = 'starting'; this.store.save(next); this.store.set('activeRequest', next.id); this.armed = false; this.lastState = null; this.startedAt = Date.now(); this.playback.error = ''; this.playback.needsGesture = false;
    try { await this.spotify.api('/me/player/play?device_id=' + device, 'PUT', { uris: [next.uri] }); }
    catch (error) { next.status = 'failed'; next.error = error instanceof Error ? error.message : 'Playback gagal.'; this.store.save(next); this.store.set('activeRequest', null); this.playback.error = next.error; }
    this.changed();
  }
  async resume() { return this.run(async () => { const device = this.device(); const current = this.current(); this.hold = false; this.store.set('queuePaused', false); this.updateAutoplayPaused(false); this.playback.error = ''; this.playback.needsGesture = false;
    if (!current && this.autoplayCurrent && !this.autoplayArmed && this.store.list('queued', 1).length) { this.autoplayCurrent = null; this.lastState = null; await this.startNext(true); return; }
    if (!current && !this.autoplayCurrent) { await this.startNext(true); return; }
    const track = current || this.autoplayCurrent!;
    this.startedAt = Date.now(); this.armed = false; this.autoplayArmed = false; if (current) { current.status = 'starting'; this.store.save(current); } await this.spotify.api('/me/player/play?device_id=' + device, 'PUT', { uris: [track.uri], position_ms: current ? Math.min(current.positionMs, Math.max(0, current.durationMs - 1000)) : Math.min(this.playback.positionMs, Math.max(0, track.durationMs - 1000)) });
    this.changed();
  }); }
  async pause() { return this.run(async () => { await this.spotify.api('/me/player/pause?device_id=' + this.device(), 'PUT'); this.hold = true; this.store.set('queuePaused', true); this.updateAutoplayPaused(true); this.playback.paused = true; this.changed(); }); }
  async next() { return this.run(async () => { const device = this.device(); const current = this.current(); if (!current && !this.autoplayCurrent && !this.store.list('queued', 1).length) return; this.hold = false; this.store.set('queuePaused', false); this.updateAutoplayPaused(false); await this.spotify.api('/me/player/pause?device_id=' + device, 'PUT'); if (current) { current.status = 'skipped'; this.store.save(current); } this.store.set('activeRequest', null); this.autoplayCurrent = null; this.armed = false; this.autoplayArmed = false; this.lastState = null; await this.startNext(true); }); }
  clear() { return this.run(async () => { const count = this.store.cancelQueued(); this.changed(); return count; }); }
  remove(id: string) { return this.run(async () => { const request = this.store.request(id); if (!request || request.status !== 'queued') throw new AppError('Request sudah diputar atau tidak ditemukan.', 409); request.status = 'cancelled'; this.store.save(request); this.changed(); }); }
  stop() { return this.run(async () => { if (this.lease && Date.now() - this.lease.updatedAt <= 30000) await this.spotify.api('/me/player/pause?device_id=' + this.device(), 'PUT'); const current = this.current(); if (current) { current.status = 'interrupted'; current.error = 'Dihentikan oleh operator.'; this.store.save(current); } this.store.set('activeRequest', null); const cleared = this.store.cancelQueued(); this.updateAutoplayPaused(true); this.autoplayCurrent = null; this.autoplayArmed = false; this.hold = true; this.store.set('queuePaused', true); this.armed = false; this.lastState = null; this.playback = { ...this.playback, paused: true, positionMs: 0, durationMs: 0, updatedAt: Date.now() }; this.changed(); return cleared; }); }
  reconcile(observation: SpotifyPlayback) {
    return this.run(async () => {
      if (!observation.syncError && observation.observedAt) this.observed = observation;
      if (!observation.syncError && observation.observedAt && this.lease?.deviceId === observation.deviceId) { this.playback.volume = observation.volume; this.playback.volumeUpdatedAt = observation.observedAt; }
      const current = this.current();
      if (current && !this.lease && !observation.syncError && observation.observedAt) {
        if (observation.current?.uri === current.uri) { current.positionMs = observation.positionMs; this.store.save(current); }
      }
      // Spotify REST can confirm the active request even when SDK telemetry
      // arrives without its track URI. Only trust the room's leased device.
      if (current?.status === 'starting' && this.lease && !observation.syncError && observation.observedAt > 0 && Date.now() - observation.observedAt < 30000 && observation.deviceId === this.lease.deviceId && observation.current?.uri === current.uri && !observation.paused) {
        current.positionMs = observation.positionMs;
        this.store.confirmStarted(current);
        this.armed = true;
        this.lastState = { uri: current.uri, paused: false, positionMs: observation.positionMs, durationMs: observation.durationMs };
        this.playback = { ...this.playback, paused: false, positionMs: observation.positionMs, durationMs: observation.durationMs, updatedAt: observation.observedAt, error: '', needsGesture: false };
        this.missingPlayback = null;
        this.changed();
        return;
      }
      // A disconnected SDK is not proof of completion. Require repeated,
      // successful Spotify reads and leave untouched requests available to play.
      if (!current || this.lease || observation.syncError || !observation.observedAt || observation.current?.uri === current.uri) { this.missingPlayback = null; return; }
      const observedAt = observation.observedAt;
      if (observedAt - Math.max(this.startedAt, current.startedAt || current.createdAt) < 30000) { this.missingPlayback = null; return; }
      if (this.missingPlayback?.requestId !== current.id) { this.missingPlayback = { requestId: current.id, firstAt: observedAt, lastAt: observedAt }; return; }
      if (observedAt <= this.missingPlayback.lastAt) return;
      this.missingPlayback.lastAt = observedAt;
      if (observedAt - this.missingPlayback.firstAt < 15000) return;
      current.status = 'interrupted';
      current.error = 'Pemutaran tidak lagi terdeteksi di Spotify. Request dipindahkan ke riwayat.';
      this.store.save(current); this.store.set('activeRequest', null);
      this.missingPlayback = null; this.armed = false; this.lastState = null;
      this.playback = { ...this.playback, paused: true, positionMs: 0, durationMs: 0, updatedAt: Date.now() };
      this.changed();
    });
  }
  async telemetry(connectionId: string, state: Telemetry) {
    return this.run(async () => { if (this.lease?.connectionId !== connectionId) return; this.lease.updatedAt = Date.now();
      const current = this.current(), previous = this.lastState;
      const elapsed = Math.max(0, (Date.now() - this.playback.updatedAt));
      const previousEstimated = previous ? previous.positionMs + (previous.paused ? 0 : elapsed) : 0;
      const nearEnd = previous && previous.durationMs > 0 && previous.durationMs - previousEstimated <= 2500;
      const rolledBack = previous && state.positionMs + 5000 < previous.positionMs;
      const ended = !!(current && !this.hold && this.armed && previous && nearEnd && (state.uri !== current.uri || rolledBack || (state.paused && (state.positionMs < 1000 || (state.durationMs > 0 && state.positionMs >= state.durationMs)))));
      this.lastState = state; this.playback = { ...this.playback, paused: state.paused, positionMs: state.positionMs, durationMs: state.durationMs, updatedAt: Date.now() };
      if (this.autoplayCurrent && !current) {
        const auto = this.autoplayCurrent;
        const autoEnded = !!(!this.hold && this.autoplayArmed && previous?.uri === auto.uri && nearEnd && (state.uri !== auto.uri || rolledBack || (state.paused && (state.positionMs < 1000 || (state.durationMs > 0 && state.positionMs >= state.durationMs)))));
        if (autoEnded) {
          this.autoplayCurrent = null; this.autoplayArmed = false; this.lastState = null;
          await this.spotify.api('/me/player/pause?device_id=' + this.device(), 'PUT'); await this.startNext(true); return;
        }
        if (state.uri === auto.uri) { if (!state.paused) { this.autoplayArmed = true; this.playback.error = ''; this.playback.needsGesture = false; } this.changed(); return; }
        if (this.autoplayArmed && state.uri && state.uri !== auto.uri) { this.autoplayCurrent = null; this.autoplayArmed = false; this.playback.error = 'Musik otomatis diganti dari luar aplikasi. Request menunggu sampai playback luar selesai.'; }
        else { this.changed(); return; }
      }
      if (ended && current) {
        current.status = 'completed'; current.positionMs = current.durationMs; this.store.save(current); this.store.set('activeRequest', null); this.armed = false;
        // Stop Spotify's own continuation; our DB owns the next request.
        await this.spotify.api('/me/player/pause?device_id=' + this.device(), 'PUT'); await this.startNext(true); return;
      }
      if (!current && !this.hold && !this.playback.error && this.store.list('queued', 1).length) {
        const externalEnded = previous && nearEnd && (state.uri !== previous.uri || rolledBack || (state.paused && (state.positionMs < 1000 || state.positionMs >= state.durationMs)));
        if (externalEnded || !state.uri) { await this.startNext(); return; }
      }
      if (current && state.uri === current.uri) {
        current.positionMs = state.positionMs;
        if (!state.paused) { this.armed = true; this.playback.error = ''; this.playback.needsGesture = false; this.store.confirmStarted(current); }
        else this.store.save(current);
      } else if (current && this.armed && state.uri && state.uri !== current.uri) {
        current.status = 'interrupted'; current.error = 'Playback diganti dari luar aplikasi.'; this.store.save(current); this.store.set('activeRequest', null); this.playback.error = 'Playback diganti dari luar aplikasi. Request menunggu tetap tersimpan; tekan Putar untuk melanjutkan antrean aplikasi.'; this.armed = false;
      }
      this.changed();
    });
  }
  error(connectionId: string, message: string, needsGesture = false) { if (this.lease?.connectionId === connectionId || !this.lease) { this.playback.error = message.slice(0, 250); this.playback.needsGesture = needsGesture; this.changed(); } }
  tick() { if (this.lease && Date.now() - this.lease.updatedAt > 30000) this.release(this.lease.connectionId); const active = this.current(); if (active?.status === 'starting' && this.startedAt && Date.now() - this.startedAt > 25000 && !this.armed && !this.playback.error) { this.playback.error = 'Browser belum mengonfirmasi audio. Tekan Aktifkan audio lalu Putar; request belum dianggap diputar.'; this.playback.needsGesture = true; this.changed(); } else if (this.autoplayCurrent && this.startedAt && Date.now() - this.startedAt > 25000 && !this.autoplayArmed && !this.playback.error && !this.hold) { this.playback.error = 'Browser belum mengonfirmasi musik otomatis. Aktifkan audio di perangkat player lalu lanjutkan pemutaran.'; this.playback.needsGesture = true; this.changed(); } }
}
