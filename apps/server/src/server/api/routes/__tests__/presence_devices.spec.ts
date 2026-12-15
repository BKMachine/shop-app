import { CalibrationRequest } from '../presence_devices.js';

describe('CalibrationRequest', () => {
  it('takes a whole dBm value, or null to go back to the default', () => {
    expect(CalibrationRequest.safeParse({ rssiAt1m: -78 }).success).toBe(true);
    expect(CalibrationRequest.safeParse({ rssiAt1m: null }).success).toBe(true);
  });

  it('rejects fractions, silly values and extra fields', () => {
    expect(CalibrationRequest.safeParse({ rssiAt1m: -78.5 }).success).toBe(false);
    expect(CalibrationRequest.safeParse({ rssiAt1m: 5 }).success).toBe(false);
    expect(CalibrationRequest.safeParse({ rssiAt1m: -200 }).success).toBe(false);
    expect(CalibrationRequest.safeParse({}).success).toBe(false);
    expect(CalibrationRequest.safeParse({ rssiAt1m: -78, id: 'x' }).success).toBe(false);
  });
});
