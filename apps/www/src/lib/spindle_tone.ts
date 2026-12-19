/**
 * Lowest spindle-time percent (share of the last hour in cycle) for each department box shade.
 * The boxes are neutral with only an edge and dot in the cost summary's rate colors, so they
 * don't read like the solid red and green machine tiles.
 */
export const SPINDLE_TONE_MIN_PERCENT = { high: 60, good: 30, fair: 15 } as const;

export type SpindleTone = 'high' | 'good' | 'fair' | 'low';

export function spindleTone(percent: number): SpindleTone {
  if (percent >= SPINDLE_TONE_MIN_PERCENT.high) return 'high';
  if (percent >= SPINDLE_TONE_MIN_PERCENT.good) return 'good';
  if (percent >= SPINDLE_TONE_MIN_PERCENT.fair) return 'fair';
  return 'low';
}
