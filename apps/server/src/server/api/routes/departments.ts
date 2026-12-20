import { zValidator } from '@hono/zod-validator';
import * as z from 'zod';
import DepartmentService from '../../../database/lib/department/department_service.js';
import mongoObjectId from '../../../utilities/mongoObjectId.js';
import { createRouter } from '../../context.js';
import { requireKnownDevice } from '../../middleware/knownDevices.js';
import { invalid } from '../../validation.js';

const router = createRouter();

const DepartmentFieldsSchema = z.strictObject({
  name: z.string().trim().min(1).max(40),
  color: z
    .string()
    .trim()
    .regex(/^#[0-9a-f]{6}$/i)
    .optional(),
});

const CreateDepartmentRequest = z.strictObject({
  department: DepartmentFieldsSchema,
});

const UpdateDepartmentRequest = z.strictObject({
  department: DepartmentFieldsSchema.extend({
    _id: mongoObjectId,
    __v: z.number().optional(),
  }),
});

router.get('/departments', async (c) => {
  const departments = await DepartmentService.list();
  return c.json(departments);
});

router.post(
  '/departments',
  requireKnownDevice,
  zValidator(
    'json',
    CreateDepartmentRequest,
    invalid('Invalid department data provided.', 'Invalid department data provided:'),
  ),
  async (c) => {
    const data = c.req.valid('json');
    const department = await DepartmentService.create(data.department);
    return c.json(department);
  },
);

router.put(
  '/departments',
  requireKnownDevice,
  zValidator(
    'json',
    UpdateDepartmentRequest,
    invalid('Invalid department data provided.', 'Invalid department data provided:'),
  ),
  async (c) => {
    const data = c.req.valid('json');
    const department = await DepartmentService.update(data.department);
    return c.json(department);
  },
);

export default router;
