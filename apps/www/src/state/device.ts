import { isAxiosError } from 'axios';
import { computed, reactive, watchEffect } from 'vue';
import api, { setViewAsRefusal } from '@/plugins/axios';
import { socket } from '@/plugins/socket';

type DeviceState = {
  current: Device | null;
  loaded: boolean;
  /** Why the server turned the device away, when it did. */
  refusal: 'not_registered' | 'blocked' | null;
  /** The device an admin is viewing the app as, in this tab; see `startViewingAs`. */
  viewAs: AdminDevice | null;
};

const VIEW_AS_KEY = 'shop-view-as';

export const deviceState = reactive<DeviceState>({
  current: null,
  loaded: false,
  refusal: null,
  viewAs: readViewAs(),
});

function readViewAs(): AdminDevice | null {
  try {
    const stored = sessionStorage.getItem(VIEW_AS_KEY);
    return stored ? (JSON.parse(stored) as AdminDevice) : null;
  } catch {
    return null;
  }
}

/**
 * The device an admin is viewing the app as, or null. Only an admin can: on any other device a
 * stored one is ignored.
 */
export const viewingAs = computed(() =>
  deviceState.current?.isAdmin && deviceState.viewAs ? deviceState.viewAs : null,
);

/**
 * The device whose permissions the app follows: this one, or the one an admin is viewing as. That
 * one is on the LAN when flagged so, or when its last request came from the shop network.
 */
export const effectiveDevice = computed<Device | null>(() => {
  const target = viewingAs.value;
  if (!target) return deviceState.current;
  if (target.blocked) return null;
  return { ...target, isLan: Boolean(target.isLan) || !target.offSite };
});

/** Why the server turns the effective device away, like `deviceState.refusal`. */
const effectiveRefusal = computed(() =>
  viewingAs.value ? (viewingAs.value.blocked ? 'blocked' : null) : deviceState.refusal,
);

/**
 * Views the app with another device's permissions, in this tab only, until `stopViewingAs`. It
 * changes only what this browser shows and lets through; the server still knows it as the admin.
 */
export function startViewingAs(device: AdminDevice) {
  sessionStorage.setItem(VIEW_AS_KEY, JSON.stringify(device));
  // Start clean, so nothing loaded with admin permissions stays on screen.
  location.assign('/');
}

export function stopViewingAs() {
  sessionStorage.removeItem(VIEW_AS_KEY);
  location.reload();
}

/**
 * Where the device stands, for the chip in the app bar: null when it can edit (or hasn't loaded).
 * An admin is never view only.
 */
export type DeviceStanding = 'not_registered' | 'waiting' | 'view_only' | 'blocked';

export const deviceStanding = computed<DeviceStanding | null>(() => {
  if (!deviceState.loaded) return null;
  const device = effectiveDevice.value;
  // Not loaded for another reason (the server unreachable): claim nothing.
  if (!device) return effectiveRefusal.value;
  if (device.isAdmin) return null;
  if (!device.approved) return 'waiting';
  if (device.readOnly) return 'view_only';
  return null;
});

/**
 * The device may change things: registered, approved, not blocked and not view only. Pages that
 * change data at a touch (the schedule's drag and drop) turn that off when it may not.
 */
export const canEdit = computed(() => deviceState.loaded && deviceStanding.value === null);

/**
 * While viewing as a device that may not save, this browser refuses saves itself, as the server
 * would for that device (the server would let the admin through).
 */
watchEffect(() => {
  if (!viewingAs.value) return setViewAsRefusal(null);
  const refusals: Record<DeviceStanding, ViewAsRefusal> = {
    blocked: 'device_blocked',
    waiting: 'device_not_approved',
    view_only: 'device_read_only',
    not_registered: 'device_not_registered',
  };
  setViewAsRefusal(deviceStanding.value ? refusals[deviceStanding.value] : null);
});

type ViewAsRefusal = Parameters<typeof setViewAsRefusal>[0];

export const isAdmin = computed(() => Boolean(effectiveDevice.value?.isAdmin));

/** The device is on the shop LAN; LAN-only pages (the status page, the wall schedule) need it. */
export const isLan = computed(() => Boolean(effectiveDevice.value?.isLan));

/**
 * The device may open the reports, which show what each machine's production is worth: an admin,
 * or a device flagged for them.
 */
export const canViewReports = computed(() =>
  Boolean(effectiveDevice.value?.isAdmin || effectiveDevice.value?.canViewReports),
);

/** The device may work the review queue: an admin, or a device flagged for it. */
export const canReview = computed(() =>
  Boolean(effectiveDevice.value?.isAdmin || effectiveDevice.value?.canReview),
);

let currentDeviceRequest: Promise<void> | null = null;

function fetchCurrentDevice(): Promise<void> {
  currentDeviceRequest = (async () => {
    try {
      const response = await api.get<{ device: Device }>('/devices/me');
      deviceState.current = response.data.device;
      deviceState.refusal = null;
      console.log('Current device:', deviceState.current);
    } catch (error) {
      deviceState.current = null;
      const code = isAxiosError<{ error?: string }>(error)
        ? error.response?.data?.error
        : undefined;
      if (code === 'device_blocked') deviceState.refusal = 'blocked';
      else if (code === 'device_not_registered') deviceState.refusal = 'not_registered';
      else deviceState.refusal = null;
    } finally {
      deviceState.loaded = true;
    }
  })();
  return currentDeviceRequest;
}

/** Resolves once the current device has loaded, fetching it if nothing has yet. */
export function currentDeviceReady(): Promise<void> {
  return currentDeviceRequest ?? fetchCurrentDevice();
}

export function setCurrentDevice(device: Device) {
  deviceState.current = device;
  deviceState.refusal = null;
  deviceState.loaded = true;
}

/**
 * An admin changed this device's settings: load them again and let the page follow. Going from
 * blocked to allowed (or back) changes what could load at all, so that reloads the page instead.
 */
socket.on('deviceChanged', async () => {
  const wasAllowed = Boolean(deviceState.current);
  await fetchCurrentDevice();
  if (wasAllowed !== Boolean(deviceState.current)) location.reload();
});
