import { findSetting, parseSetting, withCalibration } from '../espresense_settings.js';

const phone = {
  settingId: 'iBeacon:12b3ca12-ad07-428c-a433-a47e716d124a-100-40004',
  config: { id: 'phone:dave', name: "Dave's Phone" },
};

describe('ESPresense device settings', () => {
  it('reads a retained setting and skips anything else', () => {
    expect(
      parseSetting(`espresense/settings/${phone.settingId}/config`, JSON.stringify(phone.config)),
    ).toEqual(phone);
    expect(parseSetting('espresense/settings/x/config', '')).toBeNull();
    expect(parseSetting('espresense/settings/x/config', '[1]')).toBeNull();
    expect(parseSetting('espresense/rooms/office/absorption', '2.7')).toBeNull();
  });

  it('finds a device by the id its setting gives it, or the id it is stored under', () => {
    const tag = { settingId: 'tile:abc', config: { name: 'Keys' } };
    expect(findSetting([tag, phone], 'phone:dave')).toBe(phone);
    expect(findSetting([tag, phone], 'tile:abc')).toBe(tag);
    expect(findSetting([tag, phone], 'phone:kenny')).toBeUndefined();
  });

  it('sets or clears rssi@1m and keeps the rest', () => {
    const calibrated = withCalibration(phone.config, -78);
    expect(calibrated).toEqual({ id: 'phone:dave', name: "Dave's Phone", 'rssi@1m': -78 });
    expect(withCalibration(calibrated, -70)).toEqual({ ...phone.config, 'rssi@1m': -70 });
    expect(withCalibration(calibrated, null)).toEqual(phone.config);
  });
});
