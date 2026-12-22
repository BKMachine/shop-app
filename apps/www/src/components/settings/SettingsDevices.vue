<template>
  <div class="device-settings">
    <p class="device-settings__copy">
      What each device may open. A new device waits for approval and can only look until it gets it.
      Changes reach the device right away. Admin devices can open everything; making a device an
      admin is done in the database.
    </p>

    <div class="device-settings__connections">
      <v-chip
        color="success"
        label
        prepend-icon="mdi-circle"
        size="small"
        title="Registered devices with the app open right now."
        :variant="onlineDevices ? 'tonal' : 'outlined'"
      >
        {{ onlineDevices }} {{ onlineDevices === 1 ? 'device' : 'devices' }} online
      </v-chip>
      <v-chip
        label
        prepend-icon="mdi-incognito"
        size="small"
        title="Pages open on browsers that aren't a registered device, such as one that hasn't registered yet."
        :variant="anonymousConnections ? 'tonal' : 'outlined'"
      >
        {{ anonymousConnections }} anonymous
        {{ anonymousConnections === 1 ? 'connection' : 'connections' }}
      </v-chip>
    </div>

    <v-table class="device-settings__table" density="compact" fixed-header hover>
      <thead>
        <tr>
          <th>Device</th>
          <th>Last seen</th>
          <th v-for="column in FLAG_COLUMNS" :key="column.key" class="text-center">
            <span :title="column.help">{{ column.label }}</span>
          </th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="device in devices" :key="device._id" :class="{ blocked: device.blocked }">
          <td>
            <div class="device-settings__name">
              <v-icon :icon="deviceIcon(device)" size="small" />
              <span>{{ device.displayName }}</span>
              <v-chip
                v-if="connectionCount(device)"
                color="success"
                label
                prepend-icon="mdi-circle"
                size="x-small"
                :title="connectionTitle(device)"
              >
                Online{{ connectionCount(device) > 1 ? ` · ${connectionCount(device)}` : '' }}
              </v-chip>
              <v-chip v-if="device.isAdmin" color="primary" label size="x-small">Admin</v-chip>
              <v-chip v-if="!device.approved" color="warning" label size="x-small">
                Waiting for approval
              </v-chip>
              <v-chip v-else-if="device.readOnly" color="info" label size="x-small">
                View only
              </v-chip>
              <v-chip v-if="device._id === currentId" label size="x-small" variant="outlined">
                This device
              </v-chip>
              <v-btn
                aria-label="Rename"
                density="comfortable"
                icon="mdi-pencil-outline"
                size="x-small"
                variant="text"
                @click="openRename(device)"
              />
              <v-btn
                v-if="device._id !== currentId"
                aria-label="View as"
                density="comfortable"
                icon="mdi-account-eye-outline"
                size="x-small"
                title="View the app as this device, with its permissions, in this tab"
                variant="text"
                @click="startViewingAs(device)"
              />
            </div>
          </td>
          <td class="device-settings__seen" :title="seenTitle(device)">
            {{ formatSeen(device.lastSeenAt) }}
            <v-chip
              v-if="device.offSite"
              class="ml-1"
              label
              size="x-small"
              title="Its last request came from outside the shop network: LAN-only pages need the LAN override."
              variant="outlined"
            >
              off-site
            </v-chip>
          </td>
          <td v-for="column in FLAG_COLUMNS" :key="column.key" class="text-center">
            <v-switch
              class="device-settings__switch"
              :color="
                column.key === 'blocked' ? 'error' : column.key === 'readOnly' ? 'info' : 'success'
              "
              density="compact"
              :disabled="isLocked(device, column.key) || saving.has(device._id)"
              hide-details
              inset
              :model-value="switchValue(device, column.key)"
              size="small"
              @update:model-value="(value) => setFlag(device, column.key, Boolean(value))"
            />
          </td>
        </tr>
      </tbody>
    </v-table>
  </div>

  <v-dialog v-model="renameDialog" max-width="420">
    <v-card>
      <v-card-title>Rename Device</v-card-title>
      <v-card-text>
        <v-form v-model="renameValid" @submit.prevent="saveRename">
          <v-text-field
            v-model="renameValue"
            label="Name"
            :rules="[rules.required, rules.counter]"
          />
        </v-form>
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn color="success" :disabled="!renameValid" variant="elevated" @click="saveRename">
          Save
        </v-btn>
        <v-btn color="red" variant="elevated" @click="renameDialog = false">Cancel</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import api from '@/plugins/axios';
import { socket } from '@/plugins/socket';
import { toastError } from '@/plugins/vue-toast-notification';
import { deviceState, startViewingAs } from '@/state/device';

type FlagKey = 'approved' | 'readOnly' | 'canViewReports' | 'canReview' | 'isLan' | 'blocked';

const FLAG_COLUMNS: { key: FlagKey; label: string; help: string }[] = [
  {
    key: 'approved',
    label: 'Approved',
    help: 'New devices can only look until approved: they cannot save anything.',
  },
  {
    key: 'readOnly',
    label: 'View only',
    help:
      'Can look and print labels, but not save, so a viewer can’t change anything by accident ' +
      '(such as dragging a booking on the schedule).',
  },
  {
    key: 'canViewReports',
    label: 'Reports',
    help: 'Can open the reports page (production value per machine).',
  },
  { key: 'canReview', label: 'Review', help: 'Can work the review queue.' },
  {
    key: 'isLan',
    label: 'LAN override',
    help:
      'Treat as on the shop LAN when it connects from outside, such as an allowed corporate IP, ' +
      'so it can open LAN-only pages. Devices on the shop network need no override.',
  },
  { key: 'blocked', label: 'Blocked', help: 'Refused by the app until unblocked.' },
];

const devices = ref<AdminDevice[]>([]);
const connections = ref<DeviceConnections>({ devices: {}, anonymous: 0 });
const anonymousConnections = computed(() => connections.value.anonymous);
const onlineDevices = computed(
  () => Object.values(connections.value.devices).filter((count) => count > 0).length,
);
const saving = reactive(new Set<string>());
const currentId = computed(() => deviceState.current?._id);

const renameDialog = ref(false);
const renameValid = ref(true);
const renameValue = ref('');
const renaming = ref<Device | null>(null);

const rules = {
  required: (value: string) => Boolean(value?.trim()) || 'Required',
  counter: (value: string) => value.trim().length <= 60 || 'Max 60 characters',
} satisfies Rules;

// A newly registered device raises a review; show it here as it arrives. The server says when
// connections open or close, and a reconnect of this page may have missed some.
onMounted(() => {
  void fetchDevices();
  socket.on('reviews', fetchDevices);
  socket.on('connections', fetchConnections);
  socket.on('connect', fetchConnections);
});

onBeforeUnmount(() => {
  socket.off('reviews', fetchDevices);
  socket.off('connections', fetchConnections);
  socket.off('connect', fetchConnections);
});

async function fetchConnections() {
  try {
    const { data } = await api.get<DeviceConnections>('/devices/connections');
    connections.value = data;
  } catch (error) {
    console.error('Error fetching connections:', error);
  }
}

function connectionCount(device: Device) {
  return connections.value.devices[device._id] ?? 0;
}

function connectionTitle(device: Device) {
  const count = connectionCount(device);
  return `Connected now: ${count} open ${count === 1 ? 'page' : 'pages'}`;
}

async function fetchDevices() {
  try {
    const { data } = await api.get<AdminDevice[]>('/devices');
    // Devices waiting for approval first, as someone is waiting on them.
    devices.value = [...data].sort((left, right) => Number(left.approved) - Number(right.approved));
    // A device just registered was counted as anonymous until now.
    void fetchConnections();
  } catch (error) {
    console.error('Error fetching devices:', error);
    toastError('Unable to load devices.');
  }
}

/**
 * Admins can open reports and reviews anyway, and can't be blocked, unapproved or view only; nor
 * can this device, which would lock itself out.
 */
function isLocked(device: Device, key: FlagKey) {
  if (key === 'blocked' || key === 'approved' || key === 'readOnly') {
    return device.isAdmin || device._id === currentId.value;
  }
  if (key === 'canViewReports' || key === 'canReview') return device.isAdmin;
  return false;
}

function switchValue(device: Device, key: FlagKey) {
  if (device.isAdmin && (key === 'canViewReports' || key === 'canReview')) return true;
  return Boolean(device[key]);
}

async function save(device: Device, update: DeviceSettingsUpdate) {
  saving.add(device._id);
  try {
    const { data } = await api.patch<AdminDevice>(`/devices/${device._id}`, update);
    const index = devices.value.findIndex((item) => item._id === data._id);
    if (index > -1) devices.value[index] = data;
    return true;
  } catch (error) {
    console.error('Error saving device:', error);
    toastError(`Failed to update ${device.displayName}`);
    return false;
  } finally {
    saving.delete(device._id);
  }
}

function setFlag(device: Device, key: FlagKey, value: boolean) {
  void save(device, { [key]: value });
}

function openRename(device: Device) {
  renaming.value = device;
  renameValue.value = device.displayName;
  renameDialog.value = true;
}

async function saveRename() {
  const device = renaming.value;
  const displayName = renameValue.value.trim();
  if (!device || !renameValid.value) return;
  if (displayName !== device.displayName && !(await save(device, { displayName }))) return;
  renameDialog.value = false;
}

function deviceIcon(device: Device) {
  const agent = device.lastUserAgent ?? '';
  if (device.deviceType === 'android') return 'mdi-cellphone';
  if (/Android/.test(agent)) return 'mdi-tablet';
  if (device.deviceType === 'pc') return 'mdi-monitor';
  return 'mdi-robot-outline';
}

function formatSeen(value: Date | string | undefined) {
  if (!value) return '';
  const date = new Date(value);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) {
    return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
  return date.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    ...(date.getFullYear() === today.getFullYear() ? {} : { year: 'numeric' }),
  });
}

function seenTitle(device: Device) {
  return [device.lastIp, device.lastUserAgent].filter(Boolean).join('\n');
}
</script>

<style scoped>
.device-settings {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.device-settings__copy {
  margin: 0;
}

.device-settings__connections {
  display: flex;
  gap: 8px;
}

/* The list scrolls inside the panel with its column titles pinned, so the switches stay labelled. */
.device-settings__table :deep(.v-table__wrapper) {
  max-height: calc(100vh - 240px);
  overflow: auto;
}

.device-settings__name {
  display: flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}

.device-settings__seen {
  white-space: nowrap;
}

.device-settings__switch {
  display: inline-flex;
  justify-content: center;
  vertical-align: middle;
}

/* Vuetify keeps 40px for a switch of any size, which sets the row height. */
.device-settings__switch :deep(.v-selection-control) {
  min-height: 32px;
}

tr.blocked td:first-child {
  text-decoration: line-through;
  opacity: 0.6;
}
</style>
