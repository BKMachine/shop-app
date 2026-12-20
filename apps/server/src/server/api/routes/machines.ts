import { zValidator } from '@hono/zod-validator';
import { HttpError } from '@repo/utilities/errors';
import * as z from 'zod';
import MachineService from '../../../database/lib/machine/machine_service.js';
import mongoObjectId from '../../../utilities/mongoObjectId.js';
import { createRouter } from '../../context.js';
import { requireAdmin, requireKnownDevice } from '../../middleware/knownDevices.js';
import { invalid } from '../../validation.js';

const router = createRouter();
const invalidMachine = invalid('Invalid machine data provided.', 'Invalid machine data provided:');

/**
 * Whether a location is one its source can read. The status service connects to whatever a
 * location says, so it must be the kind of address that source uses and nothing else.
 */
function isLocationFor(source: MachineSource, location: string): boolean {
  switch (source) {
    // The address of the board, which is polled over HTTP.
    case 'arduino':
      return ['http:', 'https:'].includes(parseUrl(location)?.protocol ?? '');
    // The address of the machine's serial server, which needs a host and port.
    case 'serial': {
      const url = parseUrl(location);
      return Boolean(url?.hostname && url.port);
    }
    // The machine's name in its MQTT topics, so a single topic level.
    case 'focas':
      return /^[^/#+\s]+$/.test(location);
    // The device's name in the MTConnect agent.
    case 'mtconnect':
      return true;
  }
}

function parseUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

export const MachineRequest = z
  .strictObject({
    name: z.string().trim().min(1).max(60),
    displayName: z.string().trim().min(1).max(60),
    serialNumber: z.string().trim().min(1).max(60),
    brand: z.enum(['fanuc', 'mori', 'doosan', 'mitsubishi', 'haas', 'mazak', 'hanwha']),
    model: z.string().trim().min(1).max(60),
    source: z.enum(['focas', 'arduino', 'mtconnect', 'serial']),
    type: z.enum(['lathe', 'mill', 'swiss']),
    paths: z.enum(['1', '2']),
    department: mongoObjectId.nullable(),
    location: z.string().trim().min(1).max(200),
  })
  .refine(({ source, location }) => isLocationFor(source, location), {
    path: ['location'],
    message: 'Location is not an address this source can read.',
  });

/** Two machines can't be read from the same place. */
function isDuplicateLocation(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === 11000;
}

router.get('/machines', async (c) => {
  const machines = await MachineService.list();
  return c.json(machines);
});

router.post(
  '/machines',
  requireKnownDevice,
  requireAdmin,
  zValidator('json', MachineRequest, invalidMachine),
  async (c) => {
    const data = c.req.valid('json');
    try {
      const machine = await MachineService.create(data);
      return c.json(machine, 201);
    } catch (e) {
      if (isDuplicateLocation(e)) {
        throw new HttpError(409, 'Another machine already has this location.');
      }
      throw e;
    }
  },
);

router.put(
  '/machines/:id',
  requireKnownDevice,
  requireAdmin,
  zValidator('param', z.object({ id: mongoObjectId }), invalidMachine),
  zValidator('json', MachineRequest, invalidMachine),
  async (c) => {
    const { id } = c.req.valid('param');
    const data = c.req.valid('json');

    try {
      const machine = await MachineService.update(id, data);
      if (!machine) throw new HttpError(404, 'Machine not found.');
      return c.json(machine);
    } catch (e) {
      if (isDuplicateLocation(e)) {
        throw new HttpError(409, 'Another machine already has this location.');
      }
      throw e;
    }
  },
);

export default router;
