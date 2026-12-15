/**
 * What the presence sensors are reporting, built up from their MQTT messages. Two kinds:
 *
 * - ESPresense nodes (espresense/rooms/<room>/..., espresense/devices/<device>/<room>): ESP32s
 *   that hear Bluetooth devices and estimate how far away each one is.
 * - Our presence radars (presence/<id>/status, presence/<id>/state): an LD2410C on an ESP32
 *   that says whether anyone is in its room.
 *
 * No I/O here, so it can be driven message by message in tests.
 */

/** A device reading still counts this long after the node reported it. */
export const READING_TTL_MS = 30_000;
/** A node that has sent no telemetry or readings for this long is shown offline. */
export const NODE_SILENT_MS = 60_000;
/** A radar that has sent nothing for this long is shown offline (it reports every 60 s). */
export const RADAR_SILENT_MS = 150_000;
/** More than this many devices at once is noise: the nearest are kept. */
export const MAX_DEVICES = 100;
/**
 * A named device only moves to another room once that room's node puts it this much nearer
 * (metres), so it doesn't flicker between two rooms it is about halfway between.
 */
export const ROOM_SWITCH_MARGIN_M = 1;

interface NodeEntry {
  name: string;
  statusOnline: boolean;
  ip?: string;
  wifiRssi?: number;
  version?: string;
  uptimeS?: number;
  absorption?: number;
  lastHeard: number;
  /** Online as last sent out, to notice when silence turns it offline. */
  shownOnline?: boolean;
}

interface RadarEntry {
  location?: string;
  statusOnline: boolean;
  occupied: boolean;
  target?: string;
  sinceS?: number;
  sensorOk?: boolean;
  /** When `state` last arrived, for working out how long it has been in that state. */
  stateAt: number;
  lastHeard: number;
  shownOnline?: boolean;
}

const nodeOnline = (node: NodeEntry, now: number) =>
  node.statusOnline && now - node.lastHeard <= NODE_SILENT_MS;
const radarOnline = (radar: RadarEntry, now: number) =>
  radar.statusOnline && now - radar.lastHeard <= RADAR_SILENT_MS;

interface Reading {
  distance: number;
  rssi: number;
  rssiAt1m?: number;
  at: number;
}

export class PresenceState {
  private readonly nodes = new Map<string, NodeEntry>();
  private readonly radars = new Map<string, RadarEntry>();
  /** device id -> node id -> latest reading */
  private readonly readings = new Map<string, Map<string, Reading>>();
  private readonly deviceNames = new Map<string, string>();
  /**
   * Devices given an id and/or name in ESPresense (espresense/settings/<id>/config), by the id
   * they are reported under once set.
   */
  private readonly known = new Map<string, { name?: string }>();
  /** Setting topic id -> the id it gives, so a cleared setting can be forgotten. */
  private readonly knownBySetting = new Map<string, string>();
  /** Where each named device was last heard: its room's node, kept after it goes quiet. */
  private readonly lastPlace = new Map<string, { node: string } & Reading>();

  /** Takes one MQTT message. True if it changed anything worth sending on. */
  handle(topic: string, payload: string, now = Date.now()): boolean {
    const parts = topic.split('/');
    if (parts[0] === 'espresense' && parts.length === 4) {
      if (parts[1] === 'rooms')
        return this.handleRoom(parts[2] ?? '', parts[3] ?? '', payload, now);
      if (parts[1] === 'devices')
        return this.handleDevice(parts[2] ?? '', parts[3] ?? '', payload, now);
      if (parts[1] === 'settings' && parts[3] === 'config')
        return this.handleDeviceSetting(parts[2] ?? '', payload);
      return false;
    }
    if (parts[0] === 'presence' && parts.length === 3) {
      return this.handleRadar(parts[1] ?? '', parts[2] ?? '', payload, now);
    }
    return false;
  }

  /** Forgets readings that have gone stale. True if any did, or anyone's online state changed. */
  prune(now = Date.now()): boolean {
    let changed = false;
    for (const [device, byNode] of this.readings) {
      for (const [node, reading] of byNode) {
        if (now - reading.at > READING_TTL_MS) {
          byNode.delete(node);
          changed = true;
        }
      }
      if (byNode.size === 0) {
        this.readings.delete(device);
        this.deviceNames.delete(device);
      }
    }
    // Going silent turns a sensor offline without any message arriving, so check for it here.
    for (const node of this.nodes.values()) {
      const online = nodeOnline(node, now);
      if (online !== node.shownOnline) {
        node.shownOnline = online;
        changed = true;
      }
    }
    for (const radar of this.radars.values()) {
      const online = radarOnline(radar, now);
      if (online !== radar.shownOnline) {
        radar.shownOnline = online;
        changed = true;
      }
    }
    return changed;
  }

  snapshot(now = Date.now()): PresenceSnapshot {
    const nodes: PresenceNode[] = [...this.nodes].map(([id, node]) => ({
      id,
      name: node.name || id,
      online: nodeOnline(node, now),
      ip: node.ip,
      wifiRssi: node.wifiRssi,
      version: node.version,
      uptimeS: node.uptimeS,
      lastSeen: node.lastHeard ? new Date(node.lastHeard).toISOString() : null,
      absorption: node.absorption,
    }));

    const radars: PresenceRadar[] = [...this.radars].map(([id, radar]) => ({
      id,
      location: radar.location,
      online: radarOnline(radar, now),
      occupied: radar.occupied,
      target: radar.target,
      sinceS:
        radar.sinceS === undefined
          ? undefined
          : radar.sinceS + Math.round((now - radar.stateAt) / 1000),
      sensorOk: radar.sensorOk,
      lastSeen: radar.lastHeard ? new Date(radar.lastHeard).toISOString() : null,
    }));

    const devices: PresenceDevice[] = [];
    for (const [id, byNode] of this.readings) {
      const readings = [...byNode]
        .filter(([, reading]) => now - reading.at <= READING_TTL_MS)
        .map(([node, reading]) => ({
          node,
          distance: reading.distance,
          rssi: reading.rssi,
          rssiAt1m: reading.rssiAt1m,
          at: new Date(reading.at).toISOString(),
        }))
        .sort((a, b) => a.distance - b.distance);
      if (!readings.length) continue;
      const known = this.known.get(id);
      devices.push({
        id,
        name: this.deviceNames.get(id) ?? known?.name,
        known: Boolean(known),
        readings,
      });
    }
    devices.sort((a, b) => (a.readings[0]?.distance ?? 0) - (b.readings[0]?.distance ?? 0));
    // Known devices are always sent; the nearest of the rest fill up to the limit.
    const knownDevices = devices.filter((device) => device.known);
    const others = devices.filter((device) => !device.known);
    const kept = new Set([
      ...knownDevices,
      ...others.slice(0, Math.max(0, MAX_DEVICES - knownDevices.length)),
    ]);

    const whereabouts: PresenceWhereabouts[] = [...this.known].map(([id, known]) => {
      const place = this.lastPlace.get(id);
      const here = devices.some((device) => device.id === id);
      return {
        id,
        name: known.name ?? this.deviceNames.get(id) ?? id,
        here,
        node: place?.node,
        distance: place?.distance,
        rssi: place?.rssi,
        at: place ? new Date(place.at).toISOString() : undefined,
      };
    });

    return {
      nodes: nodes.sort((a, b) => a.id.localeCompare(b.id)),
      radars: radars.sort((a, b) => a.id.localeCompare(b.id)),
      devices: devices.filter((device) => kept.has(device)),
      whereabouts: whereabouts.sort((a, b) => a.name.localeCompare(b.name)),
    };
  }

  private node(id: string): NodeEntry {
    let node = this.nodes.get(id);
    if (!node) {
      node = { name: '', statusOnline: false, lastHeard: 0 };
      this.nodes.set(id, node);
    }
    return node;
  }

  private handleRoom(room: string, key: string, payload: string, now: number): boolean {
    if (!room) return false;
    if (key === 'status') {
      const node = this.node(room);
      node.statusOnline = payload === 'online';
      // A retained "online" starts the silence clock, so a dead node still goes offline.
      if (node.statusOnline) node.lastHeard = Math.max(node.lastHeard, now);
      return true;
    }
    if (key === 'name') {
      const node = this.node(room);
      const name = payload.trim();
      if (node.name === name) return false;
      node.name = name;
      return true;
    }
    if (key === 'telemetry') {
      const data = parseJson(payload);
      if (!data) return false;
      const node = this.node(room);
      node.lastHeard = now;
      node.ip = str(data.ip) ?? node.ip;
      node.wifiRssi = num(data.rssi) ?? node.wifiRssi;
      node.version = str(data.ver) ?? node.version;
      node.uptimeS = num(data.uptime) ?? node.uptimeS;
      return true;
    }
    if (key === 'absorption') {
      // Needed to calibrate devices against this node.
      const value = Number.parseFloat(payload);
      const absorption = Number.isFinite(value) && value > 0 ? value : undefined;
      const node = this.node(room);
      if (node.absorption === absorption) return false;
      node.absorption = absorption;
      return true;
    }
    // The rest are the node's settings, which the map doesn't use.
    return false;
  }

  private handleDevice(device: string, room: string, payload: string, now: number): boolean {
    if (!device || !room) return false;
    const data = parseJson(payload);
    const distance = num(data?.distance);
    const rssi = num(data?.rssi);
    if (!data || distance === undefined || rssi === undefined) return false;
    this.node(room).lastHeard = now;
    let byNode = this.readings.get(device);
    if (!byNode) {
      byNode = new Map();
      this.readings.set(device, byNode);
    }
    byNode.set(room, { distance, rssi, rssiAt1m: num(data['rssi@1m']), at: now });
    const name = str(data.name);
    if (name) this.deviceNames.set(device, name);
    if (this.known.has(device)) this.updatePlace(device, byNode, now);
    return true;
  }

  /** Puts a named device in the room of the nearest node that hears it, with some stickiness. */
  private updatePlace(device: string, byNode: Map<string, Reading>, now: number): void {
    let nearest: ({ node: string } & Reading) | undefined;
    for (const [node, reading] of byNode) {
      if (now - reading.at > READING_TTL_MS) continue;
      if (!nearest || reading.distance < nearest.distance) nearest = { node, ...reading };
    }
    if (!nearest) return;
    const current = this.lastPlace.get(device);
    const stay = current && current.node !== nearest.node ? byNode.get(current.node) : undefined;
    if (
      current &&
      stay &&
      now - stay.at <= READING_TTL_MS &&
      stay.distance <= nearest.distance + ROOM_SWITCH_MARGIN_M
    ) {
      this.lastPlace.set(device, { node: current.node, ...stay });
      return;
    }
    this.lastPlace.set(device, nearest);
  }

  /** A device's ESPresense setting: {"id": "phone:dave", "name": "Dave's Phone"}, or empty to clear. */
  private handleDeviceSetting(settingId: string, payload: string): boolean {
    if (!settingId) return false;
    const previous = this.knownBySetting.get(settingId);
    if (previous) {
      this.known.delete(previous);
      this.lastPlace.delete(previous);
    }
    this.knownBySetting.delete(settingId);
    const data = payload.trim() ? parseJson(payload) : null;
    const id = str(data?.id) ?? settingId;
    const name = str(str(data?.name)?.trim());
    // ESPresense nodes register their own beacons as node:<room>; those aren't people or tags.
    if (id.startsWith('node:')) return false;
    if (data && (str(data.id) || name)) {
      this.known.set(id, { name });
      this.knownBySetting.set(settingId, id);
    }
    return true;
  }

  private handleRadar(id: string, key: string, payload: string, now: number): boolean {
    if (!id) return false;
    let radar = this.radars.get(id);
    if (!radar) {
      radar = { statusOnline: false, occupied: false, stateAt: now, lastHeard: 0 };
      this.radars.set(id, radar);
    }
    if (key === 'status') {
      radar.statusOnline = payload === 'online';
      if (radar.statusOnline) radar.lastHeard = Math.max(radar.lastHeard, now);
      return true;
    }
    if (key === 'state') {
      const data = parseJson(payload);
      if (!data) return false;
      radar.lastHeard = now;
      radar.stateAt = now;
      radar.occupied = data.occupied === true;
      radar.location = str(data.location) ?? radar.location;
      radar.target = str(data.target);
      radar.sinceS = num(data.since_s);
      radar.sensorOk = typeof data.sensor_ok === 'boolean' ? data.sensor_ok : undefined;
      return true;
    }
    // raw (tuning stream) and cmd aren't for the map.
    return false;
  }
}

function parseJson(payload: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(payload);
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

const num = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;
const str = (value: unknown) => (typeof value === 'string' && value !== '' ? value : undefined);
