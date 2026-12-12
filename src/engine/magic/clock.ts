/** Game time uses integer milliseconds at boundaries; one round is exactly six seconds. */
export const TICKS_PER_HOUR = 3_600_000;
export const ticks = (hours: number) => Math.round(hours * TICKS_PER_HOUR);
export const at = (hours: number, delta: number) =>
  (ticks(hours) + ticks(delta)) / TICKS_PER_HOUR;
