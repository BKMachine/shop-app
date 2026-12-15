import { io } from 'socket.io-client';
import { onBeforeUnmount, onMounted, ref } from 'vue';
import api, { statusApi } from '@/plugins/axios';

/** ESPresense reports metres; the floor plan is in feet. */
export const FT_PER_M = 3.28084;

/** Placement keys: which kind of sensor and its id. */
export const nodeKey = (id: string) => `node:${id}`;
export const radarKey = (id: string) => `radar:${id}`;

/** ESPresense's path-loss default, used when a node hasn't published its own. */
export const DEFAULT_ABSORPTION = 2.7;

/**
 * The rssi@1m that makes a node read `distanceM` for a device it hears at `rssi`. ESPresense works
 * out distance = 10 ^ ((rssi@1m - rssi) / (10 * absorption)), so this solves that for rssi@1m.
 */
export function calibrationFor(rssi: number, distanceM: number, absorption = DEFAULT_ABSORPTION) {
  return Math.round(rssi + 10 * absorption * Math.log10(distanceM));
}

/** How far a node will say a device is, metres, once its rssi@1m is `rssiAt1m`. */
export function distanceFor(rssiAt1m: number, rssi: number, absorption = DEFAULT_ABSORPTION) {
  return 10 ** ((rssiAt1m - rssi) / (10 * absorption));
}

const EMPTY: PresenceSnapshot = { nodes: [], radars: [], devices: [], whereabouts: [] };

/**
 * Live presence sensor data from the status service, plus where each sensor sits on the floor
 * plan (kept by the main server). Connects while the calling component is mounted.
 */
export function useShopPresence() {
  const snapshot = ref<PresenceSnapshot>(EMPTY);
  const placements = ref(new Map<string, PresencePlacement>());
  const people = ref<PresencePerson[]>([]);
  const connected = ref(false);
  const loadError = ref<string | null>(null);

  const socket = io(import.meta.env.VITE_STATUS_API_URL, {
    transports: ['websocket', 'polling'],
    autoConnect: false,
  });

  async function refreshSnapshot() {
    try {
      const { data } = await statusApi.get<PresenceSnapshot>('/presence');
      snapshot.value = data;
      loadError.value = null;
    } catch (error) {
      console.error('Error fetching presence:', error);
      loadError.value = 'The status service did not answer.';
    }
  }

  async function refreshPlacements() {
    try {
      const { data } = await api.get<PresencePlacement[]>('/presence/placements');
      placements.value = new Map(data.map((placement) => [placement.key, placement]));
    } catch (error) {
      console.error('Error fetching sensor placements:', error);
    }
  }

  async function refreshPeople() {
    try {
      const { data } = await api.get<PresencePerson[]>('/presence/people');
      people.value = data;
    } catch (error) {
      console.error('Error fetching people:', error);
    }
  }

  /** Adds a person, or saves changes to one that has an id. */
  async function savePerson(person: Omit<PresencePerson, 'id'> & { id?: string }) {
    const { id, ...fields } = person;
    if (id) await api.put(`/presence/people/${id}`, fields);
    else await api.post('/presence/people', fields);
    await refreshPeople();
  }

  async function removePerson(id: string) {
    await api.delete(`/presence/people/${id}`);
    await refreshPeople();
  }

  /** Saves where a sensor sits. Shows it there straight away, and puts it back if saving fails. */
  async function place(key: string, x: number, y: number) {
    const before = placements.value.get(key);
    placements.value.set(key, { key, x, y });
    try {
      const { data } = await api.put<PresencePlacement>(
        `/presence/placements/${encodeURIComponent(key)}`,
        { x, y },
      );
      placements.value.set(key, data);
    } catch (error) {
      if (before) placements.value.set(key, before);
      else placements.value.delete(key);
      throw error;
    }
  }

  async function unplace(key: string) {
    const before = placements.value.get(key);
    placements.value.delete(key);
    try {
      await api.delete(`/presence/placements/${encodeURIComponent(key)}`);
    } catch (error) {
      if (before) placements.value.set(key, before);
      throw error;
    }
  }

  /** Sets a named device's rssi@1m for every node, or with null puts it back to the default. */
  async function calibrate(deviceId: string, rssiAt1m: number | null) {
    await api.put(`/presence/devices/${encodeURIComponent(deviceId)}/calibration`, { rssiAt1m });
  }

  socket.on('connect', () => {
    connected.value = true;
  });
  socket.on('disconnect', () => {
    connected.value = false;
  });
  socket.io.on('reconnect', () => void refreshSnapshot());
  socket.on('presence', (data: PresenceSnapshot) => {
    snapshot.value = data;
  });

  onMounted(() => {
    void refreshSnapshot();
    void refreshPlacements();
    void refreshPeople();
    socket.connect();
  });

  onBeforeUnmount(() => {
    socket.disconnect();
  });

  return {
    snapshot,
    placements,
    people,
    connected,
    loadError,
    place,
    unplace,
    savePerson,
    removePerson,
    calibrate,
  };
}

/**
 * Where a device probably is: each node that hears it pulls the estimate towards itself, nearer
 * nodes far harder (weight 1/d²). With one node all it says is "about this far from here", so
 * there is no point to show.
 */
export function estimatePosition(
  readings: readonly PresenceReading[],
  placements: ReadonlyMap<string, PresencePlacement>,
): { x: number; y: number } | null {
  let sumW = 0;
  let sumX = 0;
  let sumY = 0;
  let nodes = 0;
  for (const reading of readings) {
    const placement = placements.get(nodeKey(reading.node));
    if (!placement) continue;
    const d = Math.max(reading.distance * FT_PER_M, 1);
    const w = 1 / (d * d);
    sumW += w;
    sumX += placement.x * w;
    sumY += placement.y * w;
    nodes += 1;
  }
  if (nodes < 2 || sumW === 0) return null;
  return { x: sumX / sumW, y: sumY / sumW };
}

/** Where one of a person's devices puts them, and which device that is. */
export type PersonPlace = PresenceWhereabouts & { deviceId: string };

/**
 * Where a person is, from whichever of their devices says most: one heard now (the nearest, if
 * several), or else the one heard most recently. Null if none of them has been heard.
 */
export function locatePerson(
  person: PresencePerson,
  whereabouts: readonly PresenceWhereabouts[],
): PersonPlace | null {
  const theirs = whereabouts.filter((w) => person.devices.includes(w.id) && w.node);
  const here = theirs
    .filter((w) => w.here)
    .sort((a, b) => (a.distance ?? Infinity) - (b.distance ?? Infinity))[0];
  const heardAt = (w: PresenceWhereabouts) => (w.at ? Date.parse(w.at) : 0);
  const latest = [...theirs].sort((a, b) => heardAt(b) - heardAt(a))[0];
  const best = here ?? latest;
  return best ? { ...best, deviceId: best.id } : null;
}
