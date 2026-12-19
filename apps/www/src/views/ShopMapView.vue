<template>
  <div class="shop-map">
    <v-card class="shop-map__plan" rounded="lg">
      <div class="shop-map__toolbar">
        <div class="text-title-large">Shop Map</div>
        <v-chip
          :color="connected ? 'success' : 'grey'"
          :prepend-icon="connected ? 'mdi-access-point' : 'mdi-access-point-off'"
          size="small"
          variant="tonal"
        >
          {{ connected ? 'Live' : 'Not connected' }}
        </v-chip>
        <v-spacer />
        <v-btn-toggle
          v-if="isAdmin"
          v-model="editing"
          color="primary"
          density="compact"
          rounded="lg"
          variant="outlined"
        >
          <v-btn prepend-icon="mdi-cursor-move" :value="true">Move sensors</v-btn>
        </v-btn-toggle>
      </div>

      <v-alert v-if="loadError" class="mx-4 mb-2" density="compact" type="warning" variant="tonal">
        {{ loadError }}
      </v-alert>

      <div class="shop-map__canvas">
        <v-alert
          v-if="pendingPlace"
          class="shop-map__prompt"
          closable
          density="compact"
          elevation="4"
          type="info"
          variant="flat"
          @click:close="pendingPlace = null"
        >
          Click the map where {{ sensorLabel(pendingPlace) }} is.
        </v-alert>
        <svg
          ref="svgEl"
          :class="['shop-map__svg', { 'shop-map__svg--placing': pendingPlace }]"
          :viewBox="viewBox"
          @click="onMapClick"
          @pointerleave="endDrag"
          @pointermove="onDragMove"
          @pointerup="endDrag"
        >
          <title>Shop floor plan with presence sensors</title>
          <defs>
            <!-- Gradient stops can't take the colour of the shape using them, so one per tone. -->
            <radialGradient v-for="tone in TONES" :id="`signal-glow-${tone}`" :key="tone">
              <stop :class="`glow-stop glow-stop--${tone}`" offset="0%" stop-opacity="0.35" />
              <stop :class="`glow-stop glow-stop--${tone}`" offset="100%" stop-opacity="0" />
            </radialGradient>
          </defs>

          <rect class="building" :height="SHOP_DEPTH_FT" :width="SHOP_WIDTH_FT" x="0" y="0" />

          <!-- Radar zones: lit while someone is in range. -->
          <g v-for="zone in radarZones" :key="zone.key">
            <circle
              :class="['radar-zone', `radar-zone--${zone.tone}`]"
              :cx="zone.x"
              :cy="zone.y"
              :r="RADAR_RANGE_FT"
            />
          </g>

          <!-- How far each node thinks the selected device is. -->
          <g v-for="ring in signalRings" :key="ring.node" :class="`signal signal--${ring.tone}`">
            <circle
              class="signal__glow"
              :cx="ring.x"
              :cy="ring.y"
              :fill="`url(#signal-glow-${ring.tone})`"
              :r="ring.r"
            />
            <circle class="signal__ring" :cx="ring.x" :cy="ring.y" :r="ring.r" />
          </g>

          <rect
            v-for="(wall, index) in SHOP_WALLS"
            :key="`wall-${index}`"
            class="wall"
            :height="wall[3]"
            :width="wall[2]"
            :x="wall[0]"
            :y="wall[1]"
          />

          <!-- Where devices probably are. -->
          <g
            v-for="dot in deviceDots"
            :key="dot.id"
            :class="['device-dot', { 'device-dot--selected': dot.id === selectedDeviceId }]"
            @click.stop="selectDevice(dot.id)"
          >
            <circle :cx="dot.x" :cy="dot.y" r="1.4" />
            <text :x="dot.x + 2" :y="dot.y + 0.6">{{ dot.label }}</text>
          </g>

          <!-- Sensors. -->
          <g
            v-for="marker in markers"
            :key="marker.key"
            :class="[
              'sensor',
              `sensor--${marker.kind}`,
              {
                'sensor--offline': !marker.online,
                'sensor--editable': editing,
                'sensor--selected': marker.key === selectedSensorKey,
              },
            ]"
            :transform="`translate(${marker.x} ${marker.y})`"
            @click.stop="selectSensor(marker.key)"
            @pointerdown="startDrag($event, marker.key)"
          >
            <title>{{ marker.title }}</title>
            <circle v-if="marker.kind === 'node'" class="sensor__body" r="1.6" />
            <rect v-else class="sensor__body" height="2.8" rx="0.4" width="2.8" x="-1.4" y="-1.4" />
            <text class="sensor__label" y="-2.4">{{ marker.label }}</text>
          </g>
          <!-- Where we think each named person is; faded where they were last heard. -->
          <g
            v-for="person in peopleMarkers"
            :key="person.id"
            :class="[
              'person',
              person.here ? 'person--here' : 'person--away',
              { 'person--in-office': person.inOffice },
            ]"
            :transform="`translate(${person.x} ${person.y})`"
            @click.stop="person.here && selectDevice(person.deviceId)"
          >
            <title>{{ person.title }}</title>
            <circle v-if="person.here" class="person__halo" r="3.4" />
            <circle class="person__body" r="2.2" />
            <text class="person__initial">{{ initial(person.name) }}</text>
            <text class="person__name" x="3" y="0.6">{{ person.name }}</text>
          </g>
        </svg>
      </div>

      <div class="shop-map__legend text-body-small">
        <span><span class="swatch swatch--node" /> Bluetooth node</span>
        <span
          ><span class="swatch swatch--radar" />
          Radar ({{ RADAR_RANGE_FT.toFixed(0) }}
          ft)</span
        >
        <span><span class="swatch swatch--occupied" /> Occupied</span>
        <span><span class="swatch swatch--strong" /> Strong</span>
        <span><span class="swatch swatch--fair" /> Fair</span>
        <span><span class="swatch swatch--weak" /> Weak signal</span>
      </div>
    </v-card>

    <div class="shop-map__side">
      <v-card class="mb-4" rounded="lg">
        <div class="d-flex align-center pr-2">
          <v-card-title class="text-body-large pb-0">Where is everyone</v-card-title>
          <v-spacer />
          <v-btn
            v-if="isAdmin"
            prepend-icon="mdi-account-plus-outline"
            size="small"
            variant="text"
            @click="openPerson(null)"
          >
            Add person
          </v-btn>
        </div>
        <v-list v-if="whereRows.length" density="compact" lines="two">
          <v-list-item
            v-for="row in whereRows"
            :key="row.key"
            :active="Boolean(row.place?.here) && row.place?.deviceId === selectedDeviceId"
            color="primary"
            @click="row.place?.here && selectDevice(row.place.deviceId)"
          >
            <template #prepend>
              <v-avatar :color="avatarColor(row)" size="36" variant="flat">
                {{ initial(row.name) }}
              </v-avatar>
            </template>
            <v-list-item-title class="font-weight-medium">{{ row.name }}</v-list-item-title>
            <v-list-item-subtitle>{{ whereLine(row) }}</v-list-item-subtitle>
            <template v-if="isAdmin && row.person" #append>
              <v-btn
                icon="mdi-pencil-outline"
                size="small"
                title="Edit"
                variant="text"
                @click.stop="openPerson(row.person)"
              />
            </template>
          </v-list-item>
        </v-list>
        <div v-else class="pa-4 text-medium-emphasis text-body-medium">
          No one to look for yet. Add a person and pick their phone or tag (named in ESPresense).
        </div>
      </v-card>

      <PersonDialog
        v-model="personDialog"
        :nodes="snapshot.nodes"
        :person="editingPerson"
        :remove-action="deletePerson"
        :save-action="storePerson"
        :whereabouts="snapshot.whereabouts"
      />

      <CalibrateDialog
        v-model="calibrateDialog"
        :default-node="calibrating?.node ?? null"
        :device-id="calibrating?.id ?? null"
        :device-name="calibrating?.name ?? ''"
        :devices="snapshot.devices"
        :nodes="snapshot.nodes"
        :save-action="storeCalibration"
      />

      <v-card rounded="lg">
        <v-tabs v-model="tab" density="compact" grow>
          <v-tab value="devices">Devices ({{ visibleDevices.length }})</v-tab>
          <v-tab value="sensors">Sensors ({{ sensorCount }})</v-tab>
        </v-tabs>

        <v-window v-model="tab">
          <v-window-item value="devices">
            <v-switch
              v-model="knownOnly"
              class="px-4 pt-2"
              color="primary"
              density="compact"
              hide-details
              :label="`Known devices only (${knownCount} of ${snapshot.devices.length})`"
            />
            <v-list v-if="visibleDevices.length" density="compact" lines="two">
              <v-list-item
                v-for="device in visibleDevices"
                :key="device.id"
                :active="device.id === selectedDeviceId"
                color="primary"
                @click="selectDevice(device.id)"
              >
                <v-list-item-title class="device-title">{{
                  deviceLabel(device)
                }}</v-list-item-title>
                <template v-if="isAdmin && device.known" #append>
                  <v-btn
                    icon="mdi-tune-variant"
                    size="small"
                    title="Calibrate distance"
                    variant="text"
                    @click.stop="openCalibrate(device)"
                  />
                </template>
                <v-list-item-subtitle>
                  <span v-for="reading in device.readings" :key="reading.node" class="reading">
                    <span :class="`dot dot--${rssiTone(reading.rssi)}`" />
                    {{ nodeName(reading.node) }} {{ feet(reading.distance) }} ({{
                      Math.round(reading.rssi)
                    }}
                    dBm)
                  </span>
                </v-list-item-subtitle>
              </v-list-item>
            </v-list>
            <div
              v-else-if="knownOnly && snapshot.devices.length"
              class="pa-4 text-medium-emphasis text-body-medium"
            >
              None of the known devices heard in the last 30 seconds. A device is known once it is
              given a name in ESPresense.
            </div>
            <div v-else class="pa-4 text-medium-emphasis text-body-medium">
              No Bluetooth devices heard in the last 30 seconds.
            </div>
          </v-window-item>

          <v-window-item value="sensors">
            <v-list density="compact" lines="two">
              <v-list-subheader>Bluetooth nodes</v-list-subheader>
              <SensorItem
                v-for="node in snapshot.nodes"
                :key="node.id"
                :active="nodeKey(node.id) === selectedSensorKey"
                :editing="editing"
                icon="mdi-bluetooth"
                :online="node.online"
                :placed="placements.has(nodeKey(node.id))"
                :subtitle="nodeSubtitle(node)"
                :title="node.name"
                @place="startPlacing(nodeKey(node.id))"
                @select="selectSensor(nodeKey(node.id))"
                @unplace="removePlacement(nodeKey(node.id))"
              />
              <v-list-item v-if="!snapshot.nodes.length" subtitle="None reporting yet" />

              <v-list-subheader>Radar sensors</v-list-subheader>
              <SensorItem
                v-for="radar in snapshot.radars"
                :key="radar.id"
                :active="radarKey(radar.id) === selectedSensorKey"
                :editing="editing"
                :icon="radar.occupied ? 'mdi-account' : 'mdi-account-outline'"
                :online="radar.online"
                :placed="placements.has(radarKey(radar.id))"
                :subtitle="radarSubtitle(radar)"
                :title="radar.location ? `${radar.location} (${radar.id})` : radar.id"
                @place="startPlacing(radarKey(radar.id))"
                @select="selectSensor(radarKey(radar.id))"
                @unplace="removePlacement(radarKey(radar.id))"
              />
              <v-list-item v-if="!snapshot.radars.length" subtitle="None reporting yet" />
            </v-list>
          </v-window-item>
        </v-window>
      </v-card>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import CalibrateDialog from '@/components/shop_map/CalibrateDialog.vue';
import PersonDialog from '@/components/shop_map/PersonDialog.vue';
import SensorItem from '@/components/shop_map/SensorItem.vue';
import { getErrorMessage } from '@/lib/errors';
import { SHOP_DEPTH_FT, SHOP_WALLS, SHOP_WIDTH_FT } from '@/lib/shopFloorplan';
import {
  estimatePosition,
  FT_PER_M,
  locatePerson,
  nodeKey,
  type PersonPlace,
  radarKey,
  useShopPresence,
} from '@/lib/useShopPresence';
import { toastError } from '@/plugins/vue-toast-notification';
import { isAdmin } from '@/state/device';

/** The radar ignores anyone farther than 4 m (MAX_RANGE_CM in its firmware). */
const RADAR_RANGE_FT = 4 * FT_PER_M;
const MARGIN_FT = 4;
const viewBox = `${-MARGIN_FT} ${-MARGIN_FT} ${SHOP_WIDTH_FT + 2 * MARGIN_FT} ${SHOP_DEPTH_FT + 2 * MARGIN_FT}`;

const {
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
} = useShopPresence();

const tab = ref<'devices' | 'sensors'>('devices');

/** Only devices given a name in ESPresense (phones, tags), not every passer-by. Remembered. */
const KNOWN_ONLY_KEY = 'shop-map-known-only';
const knownOnly = ref(localStorage.getItem(KNOWN_ONLY_KEY) === 'true');
watch(knownOnly, (on) => localStorage.setItem(KNOWN_ONLY_KEY, String(on)));

const knownCount = computed(() => snapshot.value.devices.filter((device) => device.known).length);
const visibleDevices = computed(() =>
  knownOnly.value
    ? snapshot.value.devices.filter((device) => device.known)
    : snapshot.value.devices,
);
const editing = ref(false);
const selectedDeviceId = ref<string | null>(null);
const selectedSensorKey = ref<string | null>(null);
const pendingPlace = ref<string | null>(null);
const svgEl = ref<SVGSVGElement | null>(null);

watch(editing, (on) => {
  if (!on) pendingPlace.value = null;
});

const sensorCount = computed(() => snapshot.value.nodes.length + snapshot.value.radars.length);

const TONES = ['strong', 'fair', 'weak'] as const;
type Tone = (typeof TONES)[number];
function rssiTone(rssi: number): Tone {
  if (rssi >= -70) return 'strong';
  if (rssi >= -85) return 'fair';
  return 'weak';
}

const feet = (metres: number) => `${(metres * FT_PER_M).toFixed(0)} ft`;

function nodeName(id: string) {
  return snapshot.value.nodes.find((node) => node.id === id)?.name ?? id;
}

/** iBeacon ids are long; the uuid's first block and the major/minor are enough to tell apart. */
function deviceLabel(device: PresenceDevice) {
  if (device.name) return device.name;
  const beacon = /^iBeacon:([0-9a-f]{8})[0-9a-f-]*-(\d+)-(\d+)$/i.exec(device.id);
  if (beacon) return `Beacon ${beacon[1]}…${beacon[2]}-${beacon[3]}`;
  return device.id;
}

function sensorLabel(key: string) {
  const [kind, id = ''] = key.split(/:(.*)/s);
  if (kind === 'node') return nodeName(id);
  const radar = snapshot.value.radars.find((r) => r.id === id);
  return radar?.location ?? id;
}

function nodeSubtitle(node: PresenceNode) {
  if (!node.online) return `Offline${node.lastSeen ? `, last heard ${since(node.lastSeen)}` : ''}`;
  const wifi = node.wifiRssi === undefined ? '' : `Wi-Fi ${node.wifiRssi} dBm`;
  return [node.ip, wifi, node.version].filter(Boolean).join(' · ');
}

function radarSubtitle(radar: PresenceRadar) {
  if (!radar.online)
    return `Offline${radar.lastSeen ? `, last heard ${since(radar.lastSeen)}` : ''}`;
  const state = radar.occupied ? 'Occupied' : 'Vacant';
  const howLong = radar.sinceS === undefined ? '' : ` for ${duration(radar.sinceS)}`;
  const sensor = radar.sensorOk === false ? ' · radar not answering' : '';
  return `${state}${howLong}${sensor}`;
}

function since(iso: string) {
  return `${duration((Date.now() - Date.parse(iso)) / 1000)} ago`;
}

function duration(seconds: number) {
  if (seconds < 90) return `${Math.round(seconds)} s`;
  if (seconds < 5400) return `${Math.round(seconds / 60)} min`;
  return `${(seconds / 3600).toFixed(1)} h`;
}

interface Marker {
  key: string;
  kind: 'node' | 'radar';
  x: number;
  y: number;
  online: boolean;
  label: string;
  title: string;
}

const markers = computed<Marker[]>(() => {
  const list: Marker[] = [];
  for (const node of snapshot.value.nodes) {
    const placement = placements.value.get(nodeKey(node.id));
    if (!placement) continue;
    list.push({
      key: placement.key,
      kind: 'node',
      x: placement.x,
      y: placement.y,
      online: node.online,
      label: node.name,
      title: `${node.name}\n${nodeSubtitle(node)}`,
    });
  }
  for (const radar of snapshot.value.radars) {
    const placement = placements.value.get(radarKey(radar.id));
    if (!placement) continue;
    list.push({
      key: placement.key,
      kind: 'radar',
      x: placement.x,
      y: placement.y,
      online: radar.online,
      label: radar.location ?? radar.id,
      title: `${radar.location ?? radar.id}\n${radarSubtitle(radar)}`,
    });
  }
  return list;
});

const radarZones = computed(() =>
  snapshot.value.radars.flatMap((radar) => {
    const placement = placements.value.get(radarKey(radar.id));
    if (!placement) return [];
    const tone = !radar.online ? 'offline' : radar.occupied ? 'occupied' : 'vacant';
    return [{ key: placement.key, x: placement.x, y: placement.y, tone }];
  }),
);

const selectedDevice = computed(
  () => visibleDevices.value.find((device) => device.id === selectedDeviceId.value) ?? null,
);

const signalRings = computed(() => {
  const device = selectedDevice.value;
  if (!device) return [];
  return device.readings.flatMap((reading) => {
    const placement = placements.value.get(nodeKey(reading.node));
    if (!placement) return [];
    return [
      {
        node: reading.node,
        x: placement.x,
        y: placement.y,
        r: Math.max(reading.distance * FT_PER_M, 0.5),
        tone: rssiTone(reading.rssi),
      },
    ];
  });
});

/** Devices heard by two or more placed nodes, at their estimated spot; or the selected one. */
const deviceDots = computed(() =>
  visibleDevices.value.flatMap((device) => {
    // Named devices get a person marker instead.
    if (device.known) return [];
    const spot = estimatePosition(device.readings, placements.value);
    if (!spot) return [];
    return [{ id: device.id, label: deviceLabel(device), ...spot }];
  }),
);

const initial = (name: string) => name.trim().charAt(0).toUpperCase() || '?';

interface WhereRow {
  key: string;
  name: string;
  /** Null for a named device nobody has been given. */
  person: PresencePerson | null;
  place: PersonPlace | null;
  /** Their device is in their own office. */
  inOffice: boolean;
}

/** Each person, where their devices put them; then any named device nobody owns. */
const whereRows = computed<WhereRow[]>(() => {
  const { whereabouts } = snapshot.value;
  const rows: WhereRow[] = people.value.map((person) => {
    const place = locatePerson(person, whereabouts);
    return {
      key: `person:${person.id}`,
      name: person.name,
      person,
      place,
      inOffice: Boolean(place?.node && place.node === person.office),
    };
  });
  const owned = new Set(people.value.flatMap((person) => person.devices));
  for (const w of whereabouts) {
    if (owned.has(w.id)) continue;
    rows.push({
      key: `device:${w.id}`,
      name: w.name,
      person: null,
      place: w.node ? { ...w, deviceId: w.id } : null,
      inOffice: false,
    });
  }
  return rows;
});

/** A desk is somewhere you're "at"; anything else is a room you're "in". */
function isDesk(room: string) {
  return /desk/i.test(room);
}

function whereLine(row: WhereRow) {
  const place = row.place;
  if (!place?.node) return 'Not heard yet';
  const room = nodeName(place.node);
  let where = isDesk(room) ? `at ${room}` : `in ${room}`;
  if (row.inOffice) where = isDesk(room) ? 'at their desk' : 'in their office';
  if (!place.here) return `Last seen ${where}${place.at ? `, ${since(place.at)}` : ''}`;
  const parts = [where.charAt(0).toUpperCase() + where.slice(1)];
  if (place.distance !== undefined) parts.push(`${feet(place.distance)} from the node`);
  if (place.rssi !== undefined && rssiTone(place.rssi) === 'weak') parts.push('weak signal');
  return parts.join(' · ');
}

function avatarColor(row: WhereRow) {
  if (!row.place?.here) return 'grey';
  return row.inOffice ? 'success' : 'secondary';
}

/**
 * Where to draw each person: the spot worked out from every node that hears their device, or
 * beside the node of the room they're in (or were last heard in) when one node is all there is.
 */
const peopleMarkers = computed(() =>
  whereRows.value.flatMap((row) => {
    const place = row.place;
    if (!place?.node) return [];
    const device = place.here
      ? snapshot.value.devices.find((d) => d.id === place.deviceId)
      : undefined;
    const node = placements.value.get(nodeKey(place.node));
    const spot =
      (device && estimatePosition(device.readings, placements.value)) ??
      (node ? { x: node.x + 2.8, y: node.y + 2.8 } : null);
    if (!spot) return [];
    return [
      {
        ...spot,
        id: row.key,
        deviceId: place.deviceId,
        name: row.name,
        here: place.here,
        inOffice: row.inOffice,
        title: `${row.name}\n${whereLine(row)}`,
      },
    ];
  }),
);

const personDialog = ref(false);
const editingPerson = ref<PresencePerson | null>(null);

function openPerson(person: PresencePerson | null) {
  editingPerson.value = person;
  personDialog.value = true;
}

async function storePerson(person: Omit<PresencePerson, 'id'> & { id?: string }) {
  try {
    await savePerson(person);
  } catch (error) {
    console.error('Error saving person:', error);
    toastError(`Could not save ${person.name}.`);
    throw error;
  }
}

async function deletePerson(id: string) {
  try {
    await removePerson(id);
  } catch (error) {
    console.error('Error removing person:', error);
    toastError('Could not remove them.');
    throw error;
  }
}

const calibrateDialog = ref(false);
const calibrating = ref<{ id: string; name: string; node: string | null } | null>(null);

/** Opens the calibration for a device, starting at its owner's office node or the nearest one. */
function openCalibrate(device: PresenceDevice) {
  const owner = people.value.find((person) => person.devices.includes(device.id));
  calibrating.value = {
    id: device.id,
    name: deviceLabel(device),
    node: owner?.office ?? device.readings[0]?.node ?? null,
  };
  calibrateDialog.value = true;
}

async function storeCalibration(deviceId: string, rssiAt1m: number | null) {
  try {
    await calibrate(deviceId, rssiAt1m);
  } catch (error) {
    console.error('Error saving calibration:', error);
    toastError(`Could not save the calibration: ${getErrorMessage(error, 'unknown error')}`);
    throw error;
  }
}

function selectDevice(id: string) {
  selectedDeviceId.value = selectedDeviceId.value === id ? null : id;
  selectedSensorKey.value = null;
}

function selectSensor(key: string) {
  if (editing.value) return;
  selectedSensorKey.value = selectedSensorKey.value === key ? null : key;
  tab.value = 'sensors';
}

/** Turns a pointer position into feet on the plan. */
function toPlan(event: MouseEvent | PointerEvent) {
  const svg = svgEl.value;
  const matrix = svg?.getScreenCTM();
  if (!svg || !matrix) return null;
  const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
  return { x: point.x, y: point.y };
}

function startPlacing(key: string) {
  pendingPlace.value = key;
}

async function onMapClick(event: MouseEvent) {
  // Letting go of a dragged sensor also counts as a click on the map.
  if (justDragged) {
    justDragged = false;
    return;
  }
  const key = pendingPlace.value;
  if (!key) {
    selectedDeviceId.value = null;
    selectedSensorKey.value = null;
    return;
  }
  const spot = toPlan(event);
  if (!spot) return;
  pendingPlace.value = null;
  await save(key, spot.x, spot.y);
}

let dragging: { key: string; pointerId: number; moved: boolean } | null = null;
let justDragged = false;

function startDrag(event: PointerEvent, key: string) {
  if (!editing.value) return;
  event.preventDefault();
  dragging = { key, pointerId: event.pointerId, moved: false };
  svgEl.value?.setPointerCapture(event.pointerId);
}

function onDragMove(event: PointerEvent) {
  if (!dragging || event.pointerId !== dragging.pointerId) return;
  const spot = toPlan(event);
  if (!spot) return;
  dragging.moved = true;
  // Shown as it moves; saved once, when it is let go.
  placements.value.set(dragging.key, { key: dragging.key, x: spot.x, y: spot.y });
}

async function endDrag(event: PointerEvent) {
  if (!dragging || event.pointerId !== dragging.pointerId) return;
  const { key, moved } = dragging;
  dragging = null;
  svgEl.value?.releasePointerCapture(event.pointerId);
  const placement = placements.value.get(key);
  if (!moved || !placement) return;
  justDragged = true;
  await save(key, placement.x, placement.y);
}

async function save(key: string, x: number, y: number) {
  try {
    await place(key, x, y);
  } catch (error) {
    console.error('Error saving sensor placement:', error);
    toastError(`Could not save where ${sensorLabel(key)} is.`);
  }
}

async function removePlacement(key: string) {
  try {
    await unplace(key);
  } catch (error) {
    console.error('Error removing sensor placement:', error);
    toastError(`Could not take ${sensorLabel(key)} off the map.`);
  }
}
</script>

<style scoped>
.shop-map {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 340px;
  gap: 16px;
  padding: 16px;
  align-items: start;
}

@media (max-width: 1100px) {
  .shop-map {
    grid-template-columns: minmax(0, 1fr);
  }
}

.shop-map__toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 16px;
}

.shop-map__canvas {
  position: relative;
}

.shop-map__prompt {
  position: absolute;
  top: 8px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 1;
}

.shop-map__svg {
  display: block;
  width: 100%;
  height: auto;
  padding: 0 8px;
  touch-action: none;
  user-select: none;
}

.shop-map__svg--placing {
  cursor: crosshair;
}

.building {
  fill: rgba(var(--v-theme-on-surface), 0.03);
}

.wall {
  fill: rgba(var(--v-theme-on-surface), 0.75);
}

.radar-zone {
  stroke-width: 0.25;
}

.radar-zone--vacant {
  fill: rgba(var(--v-theme-on-surface), 0.04);
  stroke: rgba(var(--v-theme-on-surface), 0.25);
}

.radar-zone--occupied {
  fill: rgba(var(--v-theme-success), 0.25);
  stroke: rgb(var(--v-theme-success));
  animation: occupied-pulse 2.5s ease-in-out infinite;
}

.radar-zone--offline {
  fill: none;
  stroke: rgba(var(--v-theme-on-surface), 0.3);
  stroke-dasharray: 0.8 0.8;
}

@keyframes occupied-pulse {
  50% {
    fill: rgba(var(--v-theme-success), 0.12);
  }
}

.glow-stop--strong {
  stop-color: rgb(var(--v-theme-success));
}

.glow-stop--fair {
  stop-color: rgb(var(--v-theme-warning));
}

.glow-stop--weak {
  stop-color: rgb(var(--v-theme-error));
}

.signal--strong {
  color: rgb(var(--v-theme-success));
}

.signal--fair {
  color: rgb(var(--v-theme-warning));
}

.signal--weak {
  color: rgb(var(--v-theme-error));
}

.signal__ring {
  fill: none;
  stroke: currentColor;
  stroke-width: 0.3;
  stroke-dasharray: 1.2 0.6;
}

.signal__glow,
.signal__ring {
  pointer-events: none;
}

.device-dot {
  cursor: pointer;
}

.device-dot circle {
  fill: rgb(var(--v-theme-primary));
  stroke: rgb(var(--v-theme-surface));
  stroke-width: 0.4;
}

.device-dot text {
  fill: rgb(var(--v-theme-primary));
  font-size: 1.5px;
  dominant-baseline: middle;
}

.device-dot--selected circle {
  r: 2;
  fill: rgb(var(--v-theme-secondary));
}

.person {
  cursor: pointer;
}

.person__halo {
  fill: rgba(var(--v-theme-secondary), 0.25);
  animation: person-pulse 2s ease-in-out infinite;
}

@keyframes person-pulse {
  50% {
    fill: rgba(var(--v-theme-secondary), 0.05);
  }
}

.person__body {
  fill: rgb(var(--v-theme-secondary));
  stroke: rgb(var(--v-theme-surface));
  stroke-width: 0.5;
}

.person__initial {
  fill: rgb(var(--v-theme-on-secondary));
  font-size: 2.4px;
  font-weight: 700;
  text-anchor: middle;
  dominant-baseline: central;
  pointer-events: none;
}

.person__name {
  fill: rgb(var(--v-theme-on-surface));
  font-size: 1.8px;
  font-weight: 700;
  paint-order: stroke;
  stroke: rgb(var(--v-theme-surface));
  stroke-width: 0.5;
}

.person--in-office .person__body {
  fill: rgb(var(--v-theme-success));
}

.person--in-office .person__halo {
  fill: rgba(var(--v-theme-success), 0.25);
}

.person--away {
  opacity: 0.45;
}

.person--away .person__body {
  fill: rgba(var(--v-theme-on-surface), 0.5);
  stroke-dasharray: 0.6 0.4;
}

.sensor {
  cursor: pointer;
}

.sensor--editable {
  cursor: grab;
}

.sensor__body {
  stroke: rgb(var(--v-theme-surface));
  stroke-width: 0.4;
}

.sensor--node .sensor__body {
  fill: rgb(var(--v-theme-info));
}

.sensor--radar .sensor__body {
  fill: rgb(var(--v-theme-success));
}

.sensor--offline .sensor__body {
  fill: rgba(var(--v-theme-on-surface), 0.35);
}

.sensor--selected .sensor__body {
  stroke: rgb(var(--v-theme-primary));
  stroke-width: 0.6;
}

.sensor__label {
  fill: rgb(var(--v-theme-on-surface));
  font-size: 1.6px;
  font-weight: 600;
  text-anchor: middle;
  paint-order: stroke;
  stroke: rgb(var(--v-theme-surface));
  stroke-width: 0.5;
}

.shop-map__legend {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  padding: 8px 16px 12px;
  color: rgba(var(--v-theme-on-surface), 0.7);
}

.swatch,
.dot {
  display: inline-block;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  vertical-align: middle;
  margin-right: 2px;
}

.swatch--node {
  background: rgb(var(--v-theme-info));
}

.swatch--radar {
  background: rgb(var(--v-theme-success));
  border-radius: 2px;
}

.swatch--occupied {
  background: rgba(var(--v-theme-success), 0.35);
  border: 1px solid rgb(var(--v-theme-success));
}

.swatch--strong,
.dot--strong {
  background: rgb(var(--v-theme-success));
}

.swatch--fair,
.dot--fair {
  background: rgb(var(--v-theme-warning));
}

.swatch--weak,
.dot--weak {
  background: rgb(var(--v-theme-error));
}

.device-title {
  font-family: monospace;
  font-size: 0.85rem;
}

.reading {
  display: inline-block;
  margin-right: 10px;
  white-space: nowrap;
}
</style>
