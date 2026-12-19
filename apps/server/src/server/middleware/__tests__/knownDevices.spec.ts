/// <reference types="jest" />

import { jest } from '@jest/globals';
import type { NextFunction, Request, Response } from 'express';

const jestWithEsmMocks = jest as typeof jest & {
  unstable_mockModule: (
    moduleName: string,
    moduleFactory: () => Record<string, unknown>,
  ) => typeof jest;
};

const CLIENT_DEVICE_ID = 'c0ffee00-client-device-id';
const MONGO_ID = '6a8d052c729b2de8da450a2c';
const REGISTERED_AT = new Date('2026-08-25T12:00:00Z');

const findOne = jest.fn();
const updateOne = jest.fn(() => ({ exec: async () => ({ matchedCount: 1 }) }));

jestWithEsmMocks.unstable_mockModule('../../../database/lib/device/device_model.js', () => ({
  default: { findOne, updateOne },
}));

const { requireKnownDevice } = await import('../knownDevices.js');

function storedDevice() {
  return {
    _id: { toString: () => MONGO_ID },
    deviceId: CLIENT_DEVICE_ID,
    displayName: 'Dave-PC',
    approved: true,
    blocked: false,
    lastSeenAt: REGISTERED_AT,
    lastIp: '10.1.1.1',
    lastUserAgent: 'old agent',
  };
}

function request(method = 'GET'): Request {
  return {
    method,
    ip: '10.20.1.50',
    socket: {},
    headers: { 'user-agent': 'new agent' },
    header: (name: string) => (name === 'x-device-id' ? CLIENT_DEVICE_ID : undefined),
  } as unknown as Request;
}

describe('requireKnownDevice', () => {
  beforeEach(() => {
    findOne.mockReset();
    updateOne.mockClear();
  });

  it('records last seen, IP and user agent against the device the client sent', async () => {
    findOne.mockReturnValue({ exec: async () => storedDevice() });
    const next = jest.fn() as unknown as NextFunction;

    await requireKnownDevice(request(), {} as Response, next);

    expect(next).toHaveBeenCalledWith();
    expect(updateOne).toHaveBeenCalledTimes(1);
    const [filter, update] = updateOne.mock.calls[0] as unknown as [
      Record<string, unknown>,
      { $set: Record<string, unknown> },
    ];
    // Devices are looked up by the client's own id, not the Mongo _id: with the _id nothing
    // matched and these fields never changed after registration.
    expect(filter).toEqual({ deviceId: CLIENT_DEVICE_ID });
    expect(update.$set.lastIp).toBe('10.20.1.50');
    expect(update.$set.lastUserAgent).toBe('new agent');
    expect((update.$set.lastSeenAt as Date).getTime()).toBeGreaterThan(REGISTERED_AT.getTime());
  });

  it('lets a device waiting for approval read, but not change anything', async () => {
    findOne.mockReturnValue({ exec: async () => ({ ...storedDevice(), approved: false }) });
    const json = jest.fn();
    const response = { status: jest.fn(() => ({ json })) } as unknown as Response;

    for (const method of ['GET', 'HEAD']) {
      const next = jest.fn() as unknown as NextFunction;
      await requireKnownDevice(request(method), response, next);
      expect(next).toHaveBeenCalledWith();
    }

    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      const next = jest.fn() as unknown as NextFunction;
      await requireKnownDevice(request(method), response, next);
      expect(next).not.toHaveBeenCalled();
      expect(json).toHaveBeenLastCalledWith(
        expect.objectContaining({ error: 'device_not_approved' }),
      );
    }
  });
});
