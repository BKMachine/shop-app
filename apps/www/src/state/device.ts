import { computed, reactive } from 'vue';
import api from '@/plugins/axios';
import { socket } from '@/plugins/socket';

type DeviceState = {
  current: Device | null;
  loaded: boolean;
};

export const deviceState = reactive<DeviceState>({
  current: null,
  loaded: false,
});

export const isAdmin = computed(() => Boolean(deviceState.current?.isAdmin));

/** The device is on the shop LAN; LAN-only pages (the status page, the wall schedule) need it. */
export const isLan = computed(() => Boolean(deviceState.current?.isLan));

/**
 * The device may open the reports, which show what each machine's production is worth: an admin,
 * or a device flagged for them.
 */
export const canViewReports = computed(() =>
  Boolean(deviceState.current?.isAdmin || deviceState.current?.canViewReports),
);

/** The device may work the review queue: an admin, or a device flagged for it. */
export const canReview = computed(() =>
  Boolean(deviceState.current?.isAdmin || deviceState.current?.canReview),
);

let currentDeviceRequest: Promise<void> | null = null;

export function fetchCurrentDevice(): Promise<void> {
  currentDeviceRequest = (async () => {
    try {
      const response = await api.get<{ device: Device }>('/devices/me');
      deviceState.current = response.data.device;
      console.log('Current device:', deviceState.current);
    } catch {
      deviceState.current = null;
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
