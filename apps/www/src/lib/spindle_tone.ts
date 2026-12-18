/** Lowest spindle-time percent (share of the last hour in cycle) for each department box color. */
export const SPINDLE_TONE_MIN_PERCENT = { blue: 60, green: 30, yellow: 15 } as const;

export type SpindleTone = 'blue' | 'green' | 'yellow' | 'red';

export function spindleTone(percent: number): SpindleTone {
  if (percent >= SPINDLE_TONE_MIN_PERCENT.blue) return 'blue';
  if (percent >= SPINDLE_TONE_MIN_PERCENT.green) return 'green';
  if (percent >= SPINDLE_TONE_MIN_PERCENT.yellow) return 'yellow';
  return 'red';
}
