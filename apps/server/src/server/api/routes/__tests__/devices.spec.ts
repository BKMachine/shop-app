import { DeviceSettingsRequest } from '../devices.js';

describe('DeviceSettingsRequest', () => {
  it('accepts any of the permissions and a name', () => {
    expect(DeviceSettingsRequest.safeParse({ canViewReports: true }).success).toBe(true);
    expect(DeviceSettingsRequest.safeParse({ canReview: false, isLan: true }).success).toBe(true);
    expect(DeviceSettingsRequest.safeParse({ blocked: true }).success).toBe(true);
    expect(DeviceSettingsRequest.safeParse({ readOnly: true }).success).toBe(true);
    expect(DeviceSettingsRequest.safeParse({ displayName: ' Dave-Home ' }).data).toEqual({
      displayName: 'Dave-Home',
    });
  });

  it('never sets admin', () => {
    expect(DeviceSettingsRequest.safeParse({ isAdmin: true }).success).toBe(false);
    expect(DeviceSettingsRequest.safeParse({ canReview: true, isAdmin: true }).success).toBe(false);
  });

  it('rejects an empty change, a blank name and string flags', () => {
    expect(DeviceSettingsRequest.safeParse({}).success).toBe(false);
    expect(DeviceSettingsRequest.safeParse({ displayName: '  ' }).success).toBe(false);
    expect(DeviceSettingsRequest.safeParse({ canReview: 'true' }).success).toBe(false);
    expect(DeviceSettingsRequest.safeParse({ deviceId: 'abc' }).success).toBe(false);
  });
});
