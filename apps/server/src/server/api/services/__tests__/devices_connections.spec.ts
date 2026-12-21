/// <reference types="jest" />

import { jest } from '@jest/globals';

const jestWithEsmMocks = jest as typeof jest & {
  unstable_mockModule: (
    moduleName: string,
    moduleFactory: () => Record<string, unknown>,
  ) => typeof jest;
};

const liveSocketDeviceIds = jest.fn();
const findDevicesByIds = jest.fn();

jestWithEsmMocks.unstable_mockModule('../../../sockets.js', () => ({
  emitDeviceChanged: jest.fn(),
  liveSocketDeviceIds,
}));
jestWithEsmMocks.unstable_mockModule('../../../../database/lib/device/device_service.js', () => ({
  default: { findDevicesByIds },
}));
jestWithEsmMocks.unstable_mockModule('../../../../database/lib/review/review_service.js', () => ({
  default: {},
}));
jestWithEsmMocks.unstable_mockModule('../../../../logger.js', () => ({
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

const { default: Devices } = await import('../devices_service.js');

describe('connections', () => {
  it('counts open pages per registered device and the rest as anonymous', async () => {
    liveSocketDeviceIds.mockReturnValue(['press-1', 'office', 'press-1', 'unregistered', null]);
    findDevicesByIds.mockResolvedValue([
      { _id: 'db-press', deviceId: 'press-1' },
      { _id: 'db-office', deviceId: 'office' },
    ]);

    await expect(Devices.connections()).resolves.toEqual({
      devices: { 'db-press': 2, 'db-office': 1 },
      anonymous: 2,
    });
    expect(findDevicesByIds).toHaveBeenCalledWith(['press-1', 'office', 'unregistered']);
  });

  it('answers none when nothing is connected', async () => {
    liveSocketDeviceIds.mockReturnValue([]);
    findDevicesByIds.mockResolvedValue([]);

    await expect(Devices.connections()).resolves.toEqual({ devices: {}, anonymous: 0 });
  });
});
