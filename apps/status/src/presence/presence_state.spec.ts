import {
  MAX_DEVICES,
  NODE_SILENT_MS,
  PresenceState,
  RADAR_SILENT_MS,
  READING_TTL_MS,
} from './presence_state.js';

const T0 = Date.parse('2026-12-11T20:00:00Z');
const reading = (distance: number, rssi = -70, extra = {}) =>
  JSON.stringify({ mac: 'aabbccddeeff', id: 'x', rssi, distance, ...extra });

describe('presence state', () => {
  it('builds a node from its retained topics and telemetry', () => {
    const state = new PresenceState();
    expect(state.handle('espresense/rooms/dave_s_office/status', 'online', T0)).toBe(true);
    state.handle('espresense/rooms/dave_s_office/name', "Dave's Office ", T0);
    state.handle(
      'espresense/rooms/dave_s_office/telemetry',
      JSON.stringify({ ip: '10.20.1.21', uptime: 60, rssi: -78, ver: 'v5.0.0' }),
      T0,
    );
    // Settings the map doesn't use change nothing.
    expect(state.handle('espresense/rooms/dave_s_office/max_distance', '16.00', T0)).toBe(false);

    expect(state.snapshot(T0).nodes).toEqual([
      {
        id: 'dave_s_office',
        name: "Dave's Office",
        online: true,
        ip: '10.20.1.21',
        wifiRssi: -78,
        version: 'v5.0.0',
        uptimeS: 60,
        lastSeen: new Date(T0).toISOString(),
      },
    ]);
  });

  it('keeps what calibrating a device needs: node absorption and the rssi@1m of each reading', () => {
    const state = new PresenceState();
    expect(state.handle('espresense/rooms/dave_s_office/absorption', '2.70', T0)).toBe(true);
    expect(state.handle('espresense/rooms/dave_s_office/absorption', '2.70', T0)).toBe(false);
    state.handle(
      'espresense/devices/phone:dave/dave_s_office',
      reading(0.62, -53.4, { 'rssi@1m': -59 }),
      T0,
    );

    const snap = state.snapshot(T0);
    expect(snap.nodes[0]?.absorption).toBe(2.7);
    expect(snap.devices[0]?.readings[0]?.rssiAt1m).toBe(-59);

    // Garbage clears it rather than keeping a wrong number.
    expect(state.handle('espresense/rooms/dave_s_office/absorption', 'x', T0)).toBe(true);
    expect(state.snapshot(T0).nodes[0]?.absorption).toBeUndefined();
  });

  it('lists devices nearest first, with each node that hears them', () => {
    const state = new PresenceState();
    state.handle('espresense/devices/iBeacon:abc-1-2/office', reading(4.5, -80), T0);
    state.handle('espresense/devices/iBeacon:abc-1-2/shop', reading(1.2, -62), T0);
    state.handle(
      'espresense/devices/apple:1007:110/office',
      reading(13, -95, { name: 'Phone' }),
      T0,
    );

    const { devices } = state.snapshot(T0);
    expect(devices.map((d) => d.id)).toEqual(['iBeacon:abc-1-2', 'apple:1007:110']);
    expect(devices[0]?.readings.map((r) => [r.node, r.distance])).toEqual([
      ['shop', 1.2],
      ['office', 4.5],
    ]);
    expect(devices[1]?.name).toBe('Phone');
  });

  it('drops readings once they go stale', () => {
    const state = new PresenceState();
    state.handle('espresense/devices/iBeacon:abc-1-2/office', reading(2), T0);
    state.handle('espresense/devices/iBeacon:abc-1-2/shop', reading(5), T0 + 20_000);

    const later = T0 + READING_TTL_MS + 1;
    expect(state.prune(later)).toBe(true);
    expect(state.snapshot(later).devices[0]?.readings.map((r) => r.node)).toEqual(['shop']);
    expect(state.snapshot(T0 + 20_000 + READING_TTL_MS + 1).devices).toEqual([]);
  });

  it('ignores readings it cannot use', () => {
    const state = new PresenceState();
    expect(state.handle('espresense/devices/iBeacon:abc-1-2/office', 'not json', T0)).toBe(false);
    expect(state.handle('espresense/devices/iBeacon:abc-1-2/office', '{"rssi":-70}', T0)).toBe(
      false,
    );
    expect(state.handle('espresense/devices/iBeacon:abc-1-2', reading(1), T0)).toBe(false);
    expect(state.snapshot(T0).devices).toEqual([]);
  });

  it('shows a node offline when its last will arrives or it goes silent', () => {
    const state = new PresenceState();
    state.handle('espresense/rooms/office/status', 'online', T0);
    state.prune(T0);
    expect(state.snapshot(T0).nodes[0]?.online).toBe(true);

    const silent = T0 + NODE_SILENT_MS + 1;
    expect(state.prune(silent)).toBe(true);
    expect(state.snapshot(silent).nodes[0]?.online).toBe(false);
    // Only the change is news.
    expect(state.prune(silent + 5000)).toBe(false);

    state.handle('espresense/rooms/office/telemetry', '{"uptime":5}', silent + 6000);
    expect(state.snapshot(silent + 6000).nodes[0]?.online).toBe(true);
    state.handle('espresense/rooms/office/status', 'offline', silent + 7000);
    expect(state.snapshot(silent + 7000).nodes[0]?.online).toBe(false);
  });

  it('reads a radar and counts on how long it has been in its state', () => {
    const state = new PresenceState();
    state.handle('presence/presence-fa3628/status', 'online', T0);
    state.handle(
      'presence/presence-fa3628/state',
      JSON.stringify({
        device: 'presence-fa3628',
        location: 'office',
        occupied: true,
        since_s: 30,
        target: 'still',
        sensor_ok: true,
      }),
      T0,
    );
    expect(state.handle('presence/presence-fa3628/raw', '{}', T0)).toBe(false);

    expect(state.snapshot(T0 + 15_000).radars).toEqual([
      {
        id: 'presence-fa3628',
        location: 'office',
        online: true,
        occupied: true,
        target: 'still',
        sinceS: 45,
        sensorOk: true,
        lastSeen: new Date(T0).toISOString(),
      },
    ]);
    expect(state.snapshot(T0 + RADAR_SILENT_MS + 1).radars[0]?.online).toBe(false);
  });

  describe('known devices', () => {
    const SETTING =
      'espresense/settings/iBeacon:12b3ca12-ad07-428c-a433-a47e716d124a-100-40004/config';

    it('are the ones given an id or name in ESPresense', () => {
      const state = new PresenceState();
      state.handle(SETTING, JSON.stringify({ id: 'phone:dave', name: "Dave's Phone" }), T0);
      state.handle('espresense/devices/phone:dave/office', reading(0.6), T0);
      state.handle('espresense/devices/msft:cdp:0922/office', reading(0.3), T0);

      expect(state.snapshot(T0).devices.map((d) => [d.id, d.name, d.known])).toEqual([
        ['msft:cdp:0922', undefined, false],
        ['phone:dave', "Dave's Phone", true],
      ]);
    });

    it('stop being known when the setting is cleared', () => {
      const state = new PresenceState();
      state.handle(SETTING, JSON.stringify({ id: 'phone:dave' }), T0);
      state.handle(SETTING, '', T0);
      state.handle('espresense/devices/phone:dave/office', reading(1), T0);
      expect(state.snapshot(T0).devices[0]?.known).toBe(false);
    });

    it('are kept when there are too many devices to send', () => {
      const state = new PresenceState();
      state.handle(SETTING, JSON.stringify({ id: 'phone:dave' }), T0);
      for (let i = 0; i < MAX_DEVICES + 5; i++) {
        state.handle(`espresense/devices/stranger${i}/office`, reading(1 + i / 100), T0);
      }
      state.handle('espresense/devices/phone:dave/office', reading(20), T0);

      const { devices } = state.snapshot(T0);
      expect(devices).toHaveLength(MAX_DEVICES);
      expect(devices.at(-1)?.id).toBe('phone:dave');
    });
  });

  describe('whereabouts', () => {
    const SETTING =
      'espresense/settings/iBeacon:12b3ca12-ad07-428c-a433-a47e716d124a-100-40004/config';
    const named = () => {
      const state = new PresenceState();
      state.handle(SETTING, JSON.stringify({ id: 'phone:dave', name: "Dave's Phone" }), T0);
      return state;
    };

    it('put a named device in the room of the nearest node', () => {
      const state = named();
      state.handle('espresense/devices/phone:dave/office', reading(0.6, -55), T0);
      state.handle('espresense/devices/phone:dave/shop', reading(9, -88), T0);

      expect(state.snapshot(T0).whereabouts).toEqual([
        {
          id: 'phone:dave',
          name: "Dave's Phone",
          here: true,
          node: 'office',
          distance: 0.6,
          rssi: -55,
          at: new Date(T0).toISOString(),
        },
      ]);
    });

    it('only move to another room once it is clearly nearer', () => {
      const state = named();
      state.handle('espresense/devices/phone:dave/office', reading(4), T0);
      state.handle('espresense/devices/phone:dave/shop', reading(3.5), T0 + 1000);
      expect(state.snapshot(T0 + 1000).whereabouts[0]?.node).toBe('office');

      state.handle('espresense/devices/phone:dave/shop', reading(2.5), T0 + 2000);
      expect(state.snapshot(T0 + 2000).whereabouts[0]?.node).toBe('shop');
    });

    it('remember where a named device was once nothing hears it', () => {
      const state = named();
      state.handle('espresense/devices/phone:dave/office', reading(1), T0);
      const later = T0 + READING_TTL_MS + 60_000;
      state.prune(later);

      expect(state.snapshot(later).whereabouts[0]).toMatchObject({
        here: false,
        node: 'office',
        at: new Date(T0).toISOString(),
      });
    });

    it('leave out the beacons the nodes put out themselves', () => {
      const state = named();
      state.handle(
        'espresense/settings/iBeacon:e5ca1ade-f007-ba11-0000-000000000000-40-14074/config',
        JSON.stringify({ id: 'node:dave_s_office', name: "Dave's Office " }),
        T0,
      );
      expect(state.snapshot(T0).whereabouts.map((w) => w.id)).toEqual(['phone:dave']);
    });

    it('list named devices not heard yet, and nothing for unnamed ones', () => {
      const state = named();
      state.handle('espresense/devices/msft:cdp:0922/office', reading(1), T0);
      expect(state.snapshot(T0).whereabouts).toEqual([
        { id: 'phone:dave', name: "Dave's Phone", here: false },
      ]);
    });
  });
});
