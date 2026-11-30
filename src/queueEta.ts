export interface QueueEtaTrack {
  durationMs: number;
}

/** Estimated minutes until a queued track starts, accounting for the current track's remaining time. */
export function queueWaitMinutes(
  queue: QueueEtaTrack[],
  index: number,
  currentRemainingMs = 0,
): number {
  const remaining = Number.isFinite(currentRemainingMs) ? Math.max(0, currentRemainingMs) : 0;
  const before = queue.slice(0, Math.max(0, index)).reduce(
    (total, track) => total + (Number.isFinite(track.durationMs) ? Math.max(0, track.durationMs) : 0),
    remaining,
  );
  return Math.ceil(before / 60_000);
}
