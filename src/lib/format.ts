/**
 * Format milliseconds into a clean corporate leaderboard duration string.
 * Examples:
 *   8420   -> "8.4 dtk"
 *   74250  -> "01:14.3"
 */
export function formatDurationMs(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  if (safe < 60_000) {
    return `${(safe / 1000).toFixed(1)} dtk`;
  }
  const totalSec = safe / 1000;
  const mins = Math.floor(totalSec / 60);
  const secs = (totalSec % 60).toFixed(1).padStart(4, "0");
  return `${String(mins).padStart(2, "0")}:${secs}`;
}

/**
 * Format live upward stopwatch counter as MM:SS.d (e.g. "00:14.3")
 */
export function formatStopwatchMs(ms: number): string {
  const safe = Math.max(0, ms);
  const mins = Math.floor(safe / 60_000);
  const secs = Math.floor((safe % 60_000) / 1000);
  const tenths = Math.floor((safe % 1000) / 100);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${tenths}`;
}

/**
 * Format countdown seconds cleanly as MM:SS (e.g. "09:45")
 */
export function formatCountdownSec(totalSec: number): string {
  const safe = Math.max(0, Math.ceil(totalSec));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}
