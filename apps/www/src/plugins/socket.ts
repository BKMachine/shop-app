import { io } from 'socket.io-client';
import { getOrCreateDeviceId } from '@/plugins/axios';

// The device id puts the socket in its own room, so an admin's change to its settings reaches it.
// Read on every reconnect, in case the device was registered since.
export const socket = io({
  transports: ['websocket', 'polling'],
  auth: (send) => send({ deviceId: getOrCreateDeviceId() }),
});
