import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import { waitForDeviceRegistration } from '@/state/displayNameDialog';
import { toastError } from './vue-toast-notification';

type ApiErrorPayload = { error?: string; message?: string };

type DeviceAccessError = AxiosError<ApiErrorPayload> & { deviceAccessHandled?: boolean };

type RetryableConfig = InternalAxiosRequestConfig & { retriedAfterRegistration?: boolean };

const DEVICE_MESSAGES: Record<string, string> = {
  device_blocked: 'This device is blocked. Ask an admin to unblock it.',
  device_not_approved:
    "This device is waiting for an admin's approval. Until then it can look, but not save.",
  device_read_only: 'This device is view only. Ask an admin if it should be able to save.',
};

const api = axios.create({
  baseURL: '/api',
});

api.defaults.headers.common['X-Device-ID'] = getOrCreateDeviceId();

type ViewAsRefusal =
  'device_blocked' | 'device_not_approved' | 'device_read_only' | 'device_not_registered';

/** Set while an admin views the app as a device that may not save; see `state/device`. */
let viewAsRefusal: ViewAsRefusal | null = null;

export function setViewAsRefusal(refusal: ViewAsRefusal | null) {
  viewAsRefusal = refusal;
}

/** Printing changes nothing, so a view-only device may print, as the server allows. */
const PRINT_URL = /^\/?(print\/(location|item)|printers\/[^/]+\/print)$/;

// Viewing as another device: refuse its saves here, the way the server would refuse that device.
api.interceptors.request.use((config) => {
  const method = (config.method ?? 'get').toLowerCase();
  if (!viewAsRefusal || ['get', 'head', 'options'].includes(method)) return config;
  if (viewAsRefusal === 'device_read_only' && PRINT_URL.test(config.url ?? '')) return config;

  const message =
    viewAsRefusal === 'device_not_registered'
      ? "This device isn't registered, so it can't save."
      : DEVICE_MESSAGES[viewAsRefusal];
  toastError(`${message} (Viewing as another device.)`);
  const error: DeviceAccessError = new AxiosError(
    message,
    'ERR_VIEW_AS',
    config,
  ) as DeviceAccessError;
  error.deviceAccessHandled = true;
  throw error;
});

// Requests made with responseType 'blob' (PDFs) get their JSON error body as a Blob.
async function readErrorPayload(error: AxiosError): Promise<ApiErrorPayload | undefined> {
  const data = error.response?.data;
  if (data instanceof Blob) {
    try {
      const parsed = JSON.parse(await data.text()) as ApiErrorPayload;
      (error.response as { data: unknown }).data = parsed;
      return parsed;
    } catch {
      return undefined;
    }
  }
  return data as ApiErrorPayload | undefined;
}

api.interceptors.response.use(
  (response) => response,
  async (error: DeviceAccessError) => {
    const url = error.config?.url ?? '';
    if (error.response?.status !== 403 || url.includes('/devices/')) {
      return Promise.reject(error);
    }

    const code = (await readErrorPayload(error))?.error;
    const config = error.config as RetryableConfig | undefined;

    if (code === 'device_not_registered') {
      error.deviceAccessHandled = true;
      const registered = await waitForDeviceRegistration(
        "This device isn't registered yet. Name it to start using the shop app.",
      );
      // Reads are safe to repeat, so the refused action finishes on its own.
      // Changes are not resent; the user saves again.
      const method = (config?.method ?? 'get').toLowerCase();
      if (registered && config && method === 'get' && !config.retriedAfterRegistration) {
        config.retriedAfterRegistration = true;
        config.headers.set('X-Device-ID', getOrCreateDeviceId());
        return api.request(config);
      }
      return Promise.reject(error);
    }

    const message = code ? DEVICE_MESSAGES[code] : undefined;
    if (message) {
      error.deviceAccessHandled = true;
      toastError(message);
    }
    return Promise.reject(error);
  },
);

/** True when the shared handler already told the user why the device was refused. */
export function isDeviceAccessHandled(error: unknown): boolean {
  return Boolean((error as DeviceAccessError | undefined)?.deviceAccessHandled);
}

const statusApi = axios.create({
  baseURL: `${import.meta.env.VITE_STATUS_API_URL}/api`,
});

export function getOrCreateDeviceId(): string {
  const key = 'shop-device-id';
  let value = localStorage.getItem(key);

  if (!value) {
    value = crypto.randomUUID();
    localStorage.setItem(key, value);
  }

  console.log(`Device ID: ${value}`);
  return value;
}

export default api;
export { statusApi };
