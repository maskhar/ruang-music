import type { PublicRequest, Snapshot, Track } from '../server/types';

type DisplayRequest = PublicRequest & { external?: boolean; autoplay?: boolean };
const externalRequest = (track: Track, index: number): DisplayRequest => ({ ...track, id: `spotify-${index}-${track.uri}`, requester: 'Spotify', source: 'web', status: 'queued', createdAt: 0, startedAt: null, positionMs: 0, error: '', external: true });
const autoplayRequest = (track: Track): DisplayRequest => ({ ...track, id: `autoplay-${track.uri}`, requester: 'Musik otomatis', source: 'web', status: 'playing', createdAt: 0, startedAt: null, positionMs: 0, error: '', autoplay: true });

export function playbackView(state: Snapshot | null) {
  const native = state?.spotifyPlayback;
  const appQueue = state?.queue || [];
  const connected = !!state?.playback.connected;
  const managed = state?.current && (connected || native?.current?.uri === state.current.uri) ? state.current : null;
  const autoplayCurrent = !managed && state?.autoplayCurrent && (connected || native?.current?.uri === state.autoplayCurrent.uri) ? autoplayRequest(state.autoplayCurrent) : null;
  const externalCurrent = !managed && !autoplayCurrent && native?.current ? externalRequest(native.current, -1) : null;
  const current = managed || autoplayCurrent || externalCurrent;
  const nativeQueue: DisplayRequest[] = [];
  const waitingRequests: PublicRequest[] = [];
  const queue: DisplayRequest[] = appQueue;
  const useNativeProgress = current && native?.current?.uri === current.uri && (!connected || !!externalCurrent);
  const playback = state?.playback && useNativeProgress && native ? { ...state.playback, paused: native.paused, positionMs: native.positionMs, durationMs: native.durationMs, updatedAt: native.observedAt } : state?.playback;
  const hasPlayback = !!current && (connected || !!native?.deviceId);
  const volume = native?.deviceId && native.observedAt && !native.syncError && native.observedAt >= (state?.playback.volumeUpdatedAt || 0) ? native.volume : state?.playback.volume ?? 70;
  return { native, appQueue, externalCurrent, autoplayCurrent, current, nativeQueue, waitingRequests, queue, playback, hasPlayback, volume };
}
