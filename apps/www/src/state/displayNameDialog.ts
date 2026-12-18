import { reactive } from 'vue';

type DisplayNameDialogState = {
  open: boolean;
  reason?: string;
};

export const displayNameDialogState = reactive<DisplayNameDialogState>({
  open: false,
});

let waiters: Array<(registered: boolean) => void> = [];

export function openDisplayNameDialog(
  reason = 'Your device needs a display name before continuing.',
) {
  displayNameDialogState.reason = reason;
  displayNameDialogState.open = true;
}

/** Opens the dialog and resolves true once the device is registered, false on "Later". */
export function waitForDeviceRegistration(reason?: string): Promise<boolean> {
  openDisplayNameDialog(reason);
  return new Promise((resolve) => waiters.push(resolve));
}

export function closeDisplayNameDialog(registered = false) {
  displayNameDialogState.open = false;
  const pending = waiters;
  waiters = [];
  for (const resolve of pending) resolve(registered);
}
