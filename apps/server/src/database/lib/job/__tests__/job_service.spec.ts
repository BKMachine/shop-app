/// <reference types="jest" />

import { jest } from '@jest/globals';

type JobRecord = Job & { __v?: number };
type PartRecord = Pick<Part, '_id' | 'customer' | 'part' | 'description' | 'revision' | 'price'> &
  Partial<
    Pick<
      Part,
      | 'img'
      | 'routing'
      | 'additionalCosts'
      | 'material'
      | 'customerSuppliedMaterial'
      | 'subComponentIds'
      | 'derived'
    >
  >;
type CustomerRecord = Customer;
type MachineRecord = Pick<MachineData, 'name' | 'displayName' | 'type' | 'location'> & {
  _id: string;
};

const jobStore = new Map<string, JobRecord>();
const partStore = new Map<string, PartRecord>();
const customerStore = new Map<string, CustomerRecord>();
const machineStore = new Map<string, MachineRecord>();
const emit = jest.fn();
const addJobAudit = jest.fn(async () => undefined);
let nextJobNumber = 1000;
let nextJobId = 1;

const CUSTOMER_ID_1 = '507f1f77bcf86cd799439011';
const CUSTOMER_ID_2 = '507f1f77bcf86cd799439012';
const PART_ID_1 = '507f1f77bcf86cd799439021';
const PART_ID_2 = '507f1f77bcf86cd799439022';

const jestWithEsmMocks = jest as typeof jest & {
  unstable_mockModule: (
    moduleName: string,
    moduleFactory: () => Record<string, unknown>,
  ) => typeof jest;
};

function cloneValue<T>(value: T): T {
  return structuredClone(value);
}

function populateJobRecord(record: JobRecord, path?: string) {
  const nextRecord = cloneValue(record);

  if (!path || path === 'customer') {
    const customerId =
      typeof nextRecord.customer === 'string' ? nextRecord.customer : nextRecord.customer?._id;
    const customer = customerId ? customerStore.get(String(customerId)) : null;
    if (customer) nextRecord.customer = cloneValue(customer);
  }

  if (!path || path === 'part') {
    const partId = typeof nextRecord.part === 'string' ? nextRecord.part : nextRecord.part?._id;
    const part = partId ? partStore.get(String(partId)) : null;
    if (part) nextRecord.part = cloneValue(part) as unknown as Part;
  }

  return nextRecord;
}

function createJobDoc(record: JobRecord) {
  let snapshot = cloneValue(record);

  return {
    ...snapshot,
    populate(path?: string) {
      snapshot = populateJobRecord(snapshot, path);
      Object.assign(this, snapshot);
      return this;
    },
    toObject() {
      return cloneValue(snapshot);
    },
  };
}

/** A path into an array gives each entry's value, as Mongo matches any of them. */
function getNestedValue(record: Record<string, unknown>, path: string): unknown {
  return path.split('.').reduce<unknown>((value, key) => {
    if (Array.isArray(value)) {
      return value.map((entry) => (entry as Record<string, unknown> | null)?.[key]);
    }
    if (!value || typeof value !== 'object') return undefined;
    return (value as Record<string, unknown>)[key];
  }, record);
}

function compareValues(left: unknown, right: unknown, direction: 1 | -1): number {
  if (left === right) return 0;
  if (left == null) return 1;
  if (right == null) return -1;

  if (left instanceof Date && right instanceof Date) {
    return left.getTime() > right.getTime() ? direction : -direction;
  }

  if (typeof left === 'number' && typeof right === 'number') {
    return left > right ? direction : -direction;
  }

  return (
    String(left).localeCompare(String(right), undefined, {
      numeric: true,
      sensitivity: 'base',
    }) * direction
  );
}

class MockJobQuery extends Array<ReturnType<typeof createJobDoc>> {
  private workingRecords: JobRecord[];
  private skipCount = 0;
  private limitCount = Number.POSITIVE_INFINITY;

  static get [Symbol.species](): ArrayConstructor {
    return Array;
  }

  constructor(records: JobRecord[] | number = []) {
    super();
    if (typeof records === 'number') {
      this.workingRecords = [];
      return;
    }

    this.workingRecords = records.map((record) => cloneValue(record));
    this.syncDocs();
  }

  populate(path?: string): this {
    this.workingRecords = this.workingRecords.map((record) => populateJobRecord(record, path));
    this.syncDocs();
    return this;
  }

  lean(): JobRecord[] {
    return this.workingRecords.map((record) => cloneValue(record));
  }

  override sort(
    compareFn?:
      | ((a: ReturnType<typeof createJobDoc>, b: ReturnType<typeof createJobDoc>) => number)
      | Record<string, 1 | -1>,
  ): this {
    if (typeof compareFn === 'function' || compareFn === undefined) {
      return super.sort(
        compareFn as
          | ((a: ReturnType<typeof createJobDoc>, b: ReturnType<typeof createJobDoc>) => number)
          | undefined,
      ) as this;
    }

    const sortEntries = Object.entries(compareFn);
    this.workingRecords = [...this.workingRecords].sort((left, right) => {
      for (const [field, direction] of sortEntries) {
        const result = compareValues(
          getNestedValue(left as unknown as Record<string, unknown>, field),
          getNestedValue(right as unknown as Record<string, unknown>, field),
          direction,
        );
        if (result !== 0) return result;
      }

      return 0;
    });
    this.syncDocs();
    return this;
  }

  skip(value: number): this {
    this.skipCount = value;
    this.syncDocs();
    return this;
  }

  limit(value: number): this {
    this.limitCount = value;
    this.syncDocs();
    return this;
  }

  private syncDocs(): void {
    this.length = 0;
    this.push(
      ...this.workingRecords
        .slice(this.skipCount, this.skipCount + this.limitCount)
        .map((record) => createJobDoc(record)),
    );
  }
}

function matchesRegex(value: unknown, query: { $regex: string; $options: string }): boolean {
  const regex = new RegExp(query.$regex, query.$options);
  const values = Array.isArray(value) ? value : [value];
  return values.some((entry) => regex.test(String(entry ?? '')));
}

/** Enough of $elemMatch for the queries jobs make: plain values (null matches unset) and $gte. */
function elemMatches(entry: Record<string, unknown>, match: Record<string, unknown>): boolean {
  return Object.entries(match).every(([field, condition]) => {
    const actual = entry[field];
    if (condition && typeof condition === 'object' && '$gte' in condition) {
      return typeof actual === 'number' && actual >= (condition as { $gte: number }).$gte;
    }
    return condition === null ? actual == null : actual === condition;
  });
}

function jobMatchesQuery(record: JobRecord, query?: Record<string, unknown>): boolean {
  if (!query) return true;

  for (const [key, value] of Object.entries(query)) {
    if (key === '$or' && Array.isArray(value)) {
      if (!value.some((entry) => jobMatchesQuery(record, entry as Record<string, unknown>))) {
        return false;
      }
      continue;
    }

    if (key === '$and' && Array.isArray(value)) {
      if (!value.every((entry) => jobMatchesQuery(record, entry as Record<string, unknown>))) {
        return false;
      }
      continue;
    }

    if (key === 'dueDate' && value && typeof value === 'object') {
      const dateValue = record.dueDate ? new Date(record.dueDate) : null;
      const min = (value as { $gte?: Date }).$gte;
      const max = (value as { $lte?: Date }).$lte;
      if (min && (!dateValue || dateValue < min)) return false;
      if (max && (!dateValue || dateValue > max)) return false;
      continue;
    }

    const actualValue = getNestedValue(record as unknown as Record<string, unknown>, key);
    if (value && typeof value === 'object' && '$elemMatch' in value) {
      const match = (value as { $elemMatch: Record<string, unknown> }).$elemMatch;
      const entries = Array.isArray(actualValue) ? (actualValue as Record<string, unknown>[]) : [];
      if (!entries.some((entry) => elemMatches(entry, match))) return false;
      continue;
    }
    if (value && typeof value === 'object' && '$regex' in value) {
      if (!matchesRegex(actualValue, value as { $regex: string; $options: string })) {
        return false;
      }
      continue;
    }

    if (actualValue !== value) return false;
  }

  return true;
}

class MockJobModel {
  _id: string;
  __v = 0;
  jobNumber: number;
  customer: string | Customer;
  part: string | Part;
  qty: number;
  status: JobStatus;
  dueDate?: string | Date | null;
  startedOn?: string | Date | null;
  completedOn?: string | Date | null;
  materialOrderedOn?: string | Date | null;
  materialOnHandOn?: string | Date | null;
  customerPo?: string;
  priority?: JobPriority;
  notes?: string;
  customerName?: string;
  partNumber?: string;
  partDescription?: string;
  partRevision?: string;
  shipmentSchedule?: JobShipmentScheduleEntry[];
  shipmentRecords?: JobShipmentRecord[];
  productionTasks?: JobProductionTask[];
  createdAt: Date;
  updatedAt: Date;

  constructor(data: Omit<JobRecord, '_id' | 'createdAt' | 'updatedAt'>) {
    this._id = `job-${nextJobId++}`;
    this.jobNumber = data.jobNumber;
    this.customer = data.customer;
    this.part = data.part;
    this.qty = data.qty;
    this.status = data.status;
    this.dueDate = data.dueDate ?? null;
    this.startedOn = data.startedOn ?? null;
    this.completedOn = data.completedOn ?? null;
    this.materialOrderedOn = data.materialOrderedOn ?? null;
    this.materialOnHandOn = data.materialOnHandOn ?? null;
    this.customerPo = data.customerPo ?? '';
    this.priority = data.priority ?? 'normal';
    this.notes = data.notes ?? '';
    this.customerName = data.customerName ?? '';
    this.partNumber = data.partNumber ?? '';
    this.partDescription = data.partDescription ?? '';
    this.partRevision = data.partRevision ?? '';
    this.shipmentSchedule = data.shipmentSchedule ?? [];
    this.shipmentRecords = data.shipmentRecords ?? [];
    this.productionTasks = data.productionTasks ?? [];
    this.createdAt = new Date();
    this.updatedAt = new Date();
  }

  async save() {
    const record: JobRecord = cloneValue({
      _id: this._id,
      __v: this.__v,
      jobNumber: this.jobNumber,
      customer: this.customer,
      part: this.part,
      qty: this.qty,
      status: this.status,
      dueDate: this.dueDate ?? null,
      startedOn: this.startedOn ?? null,
      completedOn: this.completedOn ?? null,
      materialOrderedOn: this.materialOrderedOn ?? null,
      materialOnHandOn: this.materialOnHandOn ?? null,
      customerPo: this.customerPo ?? '',
      priority: this.priority ?? 'normal',
      notes: this.notes ?? '',
      customerName: this.customerName ?? '',
      partNumber: this.partNumber ?? '',
      partDescription: this.partDescription ?? '',
      partRevision: this.partRevision ?? '',
      shipmentSchedule: this.shipmentSchedule ?? [],
      shipmentRecords: this.shipmentRecords ?? [],
      productionTasks: this.productionTasks ?? [],
      createdAt: this.createdAt,
      updatedAt: new Date(),
    });
    jobStore.set(record._id, record);
    return createJobDoc(record);
  }

  static find(query?: Record<string, unknown>) {
    const records = Array.from(jobStore.values()).filter((record) =>
      jobMatchesQuery(record, query),
    );
    return new MockJobQuery(records);
  }

  static countDocuments(query?: Record<string, unknown>) {
    return Array.from(jobStore.values()).filter((record) => jobMatchesQuery(record, query)).length;
  }

  static findById(id: string) {
    const record = jobStore.get(String(id));
    return record ? createJobDoc(record) : null;
  }

  static findByIdAndUpdate(id: string, update: Partial<JobRecord>) {
    const current = jobStore.get(String(id));
    if (!current) return null;

    const nextRecord: JobRecord = {
      ...current,
      ...cloneValue(update),
      _id: current._id,
      createdAt: current.createdAt,
      updatedAt: new Date(),
    };
    jobStore.set(current._id, nextRecord);
    return createJobDoc(nextRecord);
  }

  static findByIdAndDelete(id: string) {
    const current = jobStore.get(String(id));
    if (!current) return null;
    jobStore.delete(String(id));
    return createJobDoc(current);
  }
}

const CustomerModelMock = {
  findById: jest.fn((id: string) => {
    const record = customerStore.get(String(id));
    return record ? cloneValue(record) : null;
  }),
};

const PartModelMock = {
  findById: jest.fn((id: string) => {
    const record = partStore.get(String(id));
    return record ? cloneValue(record) : null;
  }),
};

const MachineModelMock = {
  find: jest.fn(() => {
    const records = Array.from(machineStore.values()).map((record) => cloneValue(record));
    const query = {
      populate(_path?: string) {
        return query;
      },
      sort(sortQuery?: Record<string, 1 | -1>) {
        if (!sortQuery) return records;

        return [...records].sort((left, right) => {
          for (const [field, direction] of Object.entries(sortQuery)) {
            const result = compareValues(
              getNestedValue(left as unknown as Record<string, unknown>, field),
              getNestedValue(right as unknown as Record<string, unknown>, field),
              direction,
            );
            if (result !== 0) return result;
          }

          return 0;
        });
      },
    };

    return query;
  }),
};

jestWithEsmMocks.unstable_mockModule('../job_model.js', () => ({
  default: MockJobModel,
}));

jestWithEsmMocks.unstable_mockModule('../../customer/customer_model.js', () => ({
  default: CustomerModelMock,
}));

jestWithEsmMocks.unstable_mockModule('../../machine/index.js', () => ({
  default: MachineModelMock,
}));

jestWithEsmMocks.unstable_mockModule('../../part/part_model.js', () => ({
  default: PartModelMock,
}));

jestWithEsmMocks.unstable_mockModule('../../sequence/sequence_service.js', () => ({
  default: {
    nextValue: jest.fn(async () => nextJobNumber++),
  },
}));

jestWithEsmMocks.unstable_mockModule('../../audit/audit_service.js', () => ({
  default: {
    addJobAudit,
  },
}));

/** What the schedule has booked on each machine today, by machine id. */
const bookedToday = new Map<string, { jobId: string; jobNumber: number | null }>();

jestWithEsmMocks.unstable_mockModule('../../schedule/schedule_service.js', () => ({
  default: {
    bookedToday: jest.fn(async () => bookedToday),
    removeByJob: jest.fn(async () => undefined),
  },
}));

jestWithEsmMocks.unstable_mockModule('../../../../server/sockets.js', () => ({
  emit,
}));

async function loadJobService() {
  const module = await import('../job_service.js');
  return module;
}

function buildCustomer(overrides: Partial<CustomerRecord> = {}): CustomerRecord {
  return {
    _id: CUSTOMER_ID_1,
    name: 'Acme',
    ...overrides,
  };
}

function buildPart(overrides: Partial<PartRecord> = {}): PartRecord {
  return {
    _id: PART_ID_1,
    customer: CUSTOMER_ID_1 as unknown as Customer,
    part: 'PART-100',
    description: 'Widget',
    revision: 'A',
    price: 0,
    routing: [],
    additionalCosts: [],
    material: undefined,
    customerSuppliedMaterial: false,
    subComponentIds: [],
    derived: {
      shopRate: 0,
      directSubComponentCount: 0,
      directParentCount: 0,
      hasIncompleteSubComponentCosts: false,
    },
    ...overrides,
  };
}

function buildMachine(overrides: Partial<MachineRecord> = {}): MachineRecord {
  return {
    _id: 'machine-1',
    name: 'VF-2',
    displayName: 'VF-2',
    type: 'mill',
    location: 'Shop',
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  jobStore.clear();
  partStore.clear();
  customerStore.clear();
  machineStore.clear();
  bookedToday.clear();
  nextJobNumber = 1000;
  nextJobId = 1;
});

test('create assigns the next job number and copies snapshot fields', async () => {
  customerStore.set(CUSTOMER_ID_1, buildCustomer());
  partStore.set(PART_ID_1, buildPart());

  const { default: JobService } = await loadJobService();
  const job = await JobService.create(
    {
      customer: CUSTOMER_ID_1,
      part: PART_ID_1,
      qty: 5,
      status: 'open',
      customerPo: 'PO-55',
      priority: 'rush',
      dueDate: new Date('2026-07-20T00:00:00.000Z'),
    },
    'device-1',
  );

  expect(job.jobNumber).toBe(1000);
  expect(job.customerName).toBe('Acme');
  expect(job.partNumber).toBe('PART-100');
  expect(job.partDescription).toBe('Widget');
  expect(job.partRevision).toBe('A');
  expect(addJobAudit).toHaveBeenCalledTimes(1);
  expect(emit).toHaveBeenCalledWith('job', expect.objectContaining({ _id: job._id }));
});

test('create rejects a part that belongs to a different customer', async () => {
  customerStore.set(CUSTOMER_ID_1, buildCustomer());
  partStore.set(
    PART_ID_1,
    buildPart({
      customer: CUSTOMER_ID_2 as unknown as Customer,
    }),
  );

  const module = await loadJobService();

  await expect(
    module.default.create(
      {
        customer: CUSTOMER_ID_1,
        part: PART_ID_1,
        qty: 2,
        status: 'open',
      },
      'device-1',
    ),
  ).rejects.toBeInstanceOf(module.JobValidationError);
});

const SUB_COMPONENTS = [{ partId: PART_ID_2, qty: 1 }];

function buildDerived(directSubComponentCount: number, directParentCount: number) {
  return {
    shopRate: 0,
    directSubComponentCount,
    directParentCount,
    hasIncompleteSubComponentCosts: false,
  };
}

test.each([
  ['a top-level assembly', 0],
  ['a sub-assembly', 1],
])('create rejects %s', async (_name, directParentCount) => {
  customerStore.set(CUSTOMER_ID_1, buildCustomer());
  partStore.set(
    PART_ID_1,
    buildPart({ subComponentIds: SUB_COMPONENTS, derived: buildDerived(1, directParentCount) }),
  );

  const module = await loadJobService();

  await expect(
    module.default.create(
      { customer: CUSTOMER_ID_1, part: PART_ID_1, qty: 2, status: 'open' },
      'device-1',
    ),
  ).rejects.toThrow(module.JobValidationError);
  expect(jobStore.size).toBe(0);
});

test('create allows a sub-component with no sub-components of its own', async () => {
  customerStore.set(CUSTOMER_ID_1, buildCustomer());
  partStore.set(PART_ID_1, buildPart({ derived: buildDerived(0, 1) }));

  const { default: JobService } = await loadJobService();
  await JobService.create(
    { customer: CUSTOMER_ID_1, part: PART_ID_1, qty: 2, status: 'open' },
    'device-1',
  );
  expect(jobStore.size).toBe(1);
});

test('update keeps existing assembly jobs editable but rejects switching to an assembly', async () => {
  customerStore.set(CUSTOMER_ID_1, buildCustomer());
  partStore.set(PART_ID_1, buildPart());
  partStore.set(PART_ID_2, buildPart({ _id: PART_ID_2 }));

  const module = await loadJobService();
  const JobService = module.default;
  const fields = { customer: CUSTOMER_ID_1, qty: 2, status: 'open' as const };
  const existing = await JobService.create({ ...fields, part: PART_ID_1 }, 'device-1');
  const other = await JobService.create({ ...fields, part: PART_ID_2 }, 'device-1');

  // PART_ID_1 becomes an assembly after its job was made.
  partStore.set(
    PART_ID_1,
    buildPart({ subComponentIds: SUB_COMPONENTS, derived: buildDerived(1, 0) }),
  );

  const closed = await JobService.update(
    {
      ...fields,
      _id: String(existing._id),
      jobNumber: existing.jobNumber,
      part: PART_ID_1,
      status: 'closed',
    },
    'device-1',
  );
  expect(closed.status).toBe('closed');

  await expect(
    JobService.update(
      { ...fields, _id: String(other._id), jobNumber: other.jobNumber, part: PART_ID_1 },
      'device-1',
    ),
  ).rejects.toThrow(module.JobValidationError);
});

test('update closes a job and auto-fills completedOn when missing', async () => {
  customerStore.set(CUSTOMER_ID_1, buildCustomer());
  partStore.set(PART_ID_1, buildPart());
  jobStore.set('job-1', {
    _id: 'job-1',
    jobNumber: 1001,
    customer: CUSTOMER_ID_1 as unknown as Customer,
    part: PART_ID_1 as unknown as Part,
    qty: 3,
    status: 'open',
    dueDate: null,
    startedOn: null,
    completedOn: null,
    customerPo: '',
    priority: 'normal',
    notes: '',
    customerName: 'Acme',
    partNumber: 'PART-100',
    partDescription: 'Widget',
    partRevision: 'A',
    createdAt: new Date('2026-07-15T00:00:00.000Z'),
    updatedAt: new Date('2026-07-15T00:00:00.000Z'),
  });

  const { default: JobService } = await loadJobService();
  const updated = await JobService.update(
    {
      _id: 'job-1',
      jobNumber: 1001,
      customer: CUSTOMER_ID_1,
      part: PART_ID_1,
      qty: 3,
      status: 'closed',
    },
    'device-1',
  );

  expect(updated.status).toBe('closed');
  expect(updated.completedOn).toBeTruthy();
  expect(addJobAudit).toHaveBeenCalledTimes(1);
});

test('update in-process job auto-fills startedOn when missing', async () => {
  customerStore.set(CUSTOMER_ID_1, buildCustomer());
  partStore.set(PART_ID_1, buildPart());
  jobStore.set('job-1', {
    _id: 'job-1',
    jobNumber: 1001,
    customer: CUSTOMER_ID_1 as unknown as Customer,
    part: PART_ID_1 as unknown as Part,
    qty: 3,
    status: 'open',
    dueDate: null,
    startedOn: null,
    completedOn: null,
    customerPo: '',
    priority: 'normal',
    notes: '',
    customerName: 'Acme',
    partNumber: 'PART-100',
    partDescription: 'Widget',
    partRevision: 'A',
    createdAt: new Date('2026-07-15T00:00:00.000Z'),
    updatedAt: new Date('2026-07-15T00:00:00.000Z'),
  });

  const { default: JobService } = await loadJobService();
  const updated = await JobService.update(
    {
      _id: 'job-1',
      jobNumber: 1001,
      customer: CUSTOMER_ID_1,
      part: PART_ID_1,
      qty: 3,
      status: 'in_process',
    },
    'device-1',
  );

  expect(updated.status).toBe('in_process');
  expect(updated.startedOn).toBeTruthy();
  expect(addJobAudit).toHaveBeenCalledTimes(1);
});

test('update stores material ordered and material on hand timestamps', async () => {
  customerStore.set(CUSTOMER_ID_1, buildCustomer());
  partStore.set(PART_ID_1, buildPart());
  jobStore.set('job-1', {
    _id: 'job-1',
    jobNumber: 1001,
    customer: CUSTOMER_ID_1 as unknown as Customer,
    part: PART_ID_1 as unknown as Part,
    qty: 3,
    status: 'open',
    dueDate: null,
    startedOn: null,
    completedOn: null,
    materialOrderedOn: null,
    materialOnHandOn: null,
    customerPo: '',
    priority: 'normal',
    notes: '',
    customerName: 'Acme',
    partNumber: 'PART-100',
    partDescription: 'Widget',
    partRevision: 'A',
    createdAt: new Date('2026-07-15T00:00:00.000Z'),
    updatedAt: new Date('2026-07-15T00:00:00.000Z'),
  });

  const { default: JobService } = await loadJobService();
  const updated = await JobService.update(
    {
      _id: 'job-1',
      jobNumber: 1001,
      customer: CUSTOMER_ID_1,
      part: PART_ID_1,
      qty: 3,
      status: 'open',
      materialOrderedOn: new Date('2026-07-16T12:00:00.000Z'),
      materialOnHandOn: new Date('2026-07-17T12:00:00.000Z'),
    },
    'device-1',
  );

  expect(updated.materialOrderedOn).toEqual(new Date('2026-07-16T12:00:00.000Z'));
  expect(updated.materialOnHandOn).toEqual(new Date('2026-07-17T12:00:00.000Z'));
});

function taskJob(id: string, jobNumber: number, productionTasks: JobProductionTask[]) {
  return {
    _id: id,
    jobNumber,
    customer: CUSTOMER_ID_1 as unknown as Customer,
    part: PART_ID_1 as unknown as Part,
    qty: 3,
    status: 'in_process' as const,
    dueDate: null,
    startedOn: null,
    completedOn: null,
    customerPo: '',
    priority: 'normal' as const,
    notes: '',
    customerName: 'Acme',
    partNumber: 'PART-100',
    partDescription: 'Widget',
    partRevision: 'A',
    productionTasks,
    createdAt: new Date('2026-07-15T00:00:00.000Z'),
    updatedAt: new Date('2026-07-15T00:00:00.000Z'),
  };
}

const millTask = (fields: Partial<JobProductionTask>): JobProductionTask => ({
  id: 'task',
  machineId: 'machine-1',
  machineName: 'VF-2',
  machineType: 'mill',
  op: 20,
  operation: 'Mill flats',
  startedAt: new Date('2026-07-16T14:00:00.000Z'),
  endedAt: null,
  ...fields,
});

test("a task just started takes the parts per cycle of the part's last task for that op", async () => {
  customerStore.set(CUSTOMER_ID_1, buildCustomer());
  partStore.set(PART_ID_1, buildPart());
  jobStore.set(
    'job-0',
    taskJob('job-0', 1000, [
      millTask({ id: 'older', partsPerCount: 4, startedAt: new Date('2026-07-01T14:00:00Z') }),
      millTask({ id: 'latest', partsPerCount: 2, startedAt: new Date('2026-07-10T14:00:00Z') }),
    ]),
  );
  jobStore.set('job-1', taskJob('job-1', 1001, []));

  const { default: JobService } = await loadJobService();
  const updated = await JobService.update(
    {
      _id: 'job-1',
      jobNumber: 1001,
      customer: CUSTOMER_ID_1,
      part: PART_ID_1,
      qty: 3,
      status: 'in_process',
      productionTasks: [millTask({ id: 'op20' }), millTask({ id: 'op30', op: 30 })],
    },
    'device-1',
  );

  expect(updated.productionTasks?.map((task) => [task.id, task.partsPerCount])).toEqual([
    ['op20', 2],
    ['op30', 1],
  ]);
});

test("a save that leaves a task's parts per cycle out keeps the one it had", async () => {
  customerStore.set(CUSTOMER_ID_1, buildCustomer());
  partStore.set(PART_ID_1, buildPart());
  jobStore.set('job-1', taskJob('job-1', 1001, [millTask({ id: 'running', partsPerCount: 3 })]));

  const { default: JobService } = await loadJobService();
  const save = (task: JobProductionTask) =>
    JobService.update(
      {
        _id: 'job-1',
        jobNumber: 1001,
        customer: CUSTOMER_ID_1,
        part: PART_ID_1,
        qty: 3,
        status: 'in_process',
        productionTasks: [task],
      },
      'device-1',
    );

  const kept = await save(millTask({ id: 'running' }));
  expect(kept.productionTasks?.[0]?.partsPerCount).toBe(3);
  const changed = await save(millTask({ id: 'running', partsPerCount: 1 }));
  expect(changed.productionTasks?.[0]?.partsPerCount).toBe(1);
});

test('update stores production tasks on the job', async () => {
  customerStore.set(CUSTOMER_ID_1, buildCustomer());
  partStore.set(PART_ID_1, buildPart());
  jobStore.set('job-1', {
    _id: 'job-1',
    jobNumber: 1001,
    customer: CUSTOMER_ID_1 as unknown as Customer,
    part: PART_ID_1 as unknown as Part,
    qty: 3,
    status: 'open',
    dueDate: null,
    startedOn: null,
    completedOn: null,
    customerPo: '',
    priority: 'normal',
    notes: '',
    customerName: 'Acme',
    partNumber: 'PART-100',
    partDescription: 'Widget',
    partRevision: 'A',
    productionTasks: [],
    createdAt: new Date('2026-07-15T00:00:00.000Z'),
    updatedAt: new Date('2026-07-15T00:00:00.000Z'),
  });

  const { default: JobService } = await loadJobService();
  const updated = await JobService.update(
    {
      _id: 'job-1',
      jobNumber: 1001,
      customer: CUSTOMER_ID_1,
      part: PART_ID_1,
      qty: 3,
      status: 'in_process',
      productionTasks: [
        {
          id: 'task-1',
          machineId: 'machine-1',
          machineName: 'VF-2',
          machineType: 'mill',
          op: 20,
          operation: ' Mill flats ',
          startedAt: new Date('2026-07-16T14:00:00.000Z'),
          endedAt: new Date('2026-07-16T15:30:00.000Z'),
        },
      ],
    },
    'device-1',
  );

  expect(updated.productionTasks).toEqual([
    expect.objectContaining({
      id: 'task-1',
      machineId: 'machine-1',
      machineName: 'VF-2',
      machineType: 'mill',
      op: 20,
      operation: 'Mill flats',
    }),
  ]);
  expect(updated.status).toBe('in_process');
});

test('update stores reopened production task runs and derives task start and end', async () => {
  customerStore.set(CUSTOMER_ID_1, buildCustomer());
  partStore.set(PART_ID_1, buildPart());
  jobStore.set('job-1', {
    _id: 'job-1',
    jobNumber: 1001,
    customer: CUSTOMER_ID_1 as unknown as Customer,
    part: PART_ID_1 as unknown as Part,
    qty: 3,
    actualProductionQty: 3,
    status: 'machining_complete',
    dueDate: null,
    startedOn: new Date('2026-07-16T14:00:00.000Z'),
    completedOn: null,
    customerPo: '',
    priority: 'normal',
    notes: '',
    customerName: 'Acme',
    partNumber: 'PART-100',
    partDescription: 'Widget',
    partRevision: 'A',
    productionTasks: [
      {
        id: 'task-1',
        machineId: 'machine-1',
        machineName: 'VF-2',
        machineType: 'mill',
        startedAt: new Date('2026-07-16T14:00:00.000Z'),
        endedAt: new Date('2026-07-16T15:00:00.000Z'),
      },
    ],
    createdAt: new Date('2026-07-15T00:00:00.000Z'),
    updatedAt: new Date('2026-07-15T00:00:00.000Z'),
  });

  const { default: JobService } = await loadJobService();
  const updated = await JobService.update(
    {
      _id: 'job-1',
      jobNumber: 1001,
      customer: CUSTOMER_ID_1,
      part: PART_ID_1,
      qty: 3,
      status: 'in_process',
      productionTasks: [
        {
          id: 'task-1',
          machineId: 'machine-1',
          machineName: 'VF-2',
          machineType: 'mill',
          startedAt: new Date('2026-07-16T14:00:00.000Z'),
          endedAt: null,
          runs: [
            {
              startedAt: new Date('2026-07-16T14:00:00.000Z'),
              endedAt: new Date('2026-07-16T15:00:00.000Z'),
            },
            { startedAt: new Date('2026-07-17T14:00:00.000Z'), endedAt: null },
          ],
        },
      ],
    },
    'device-1',
  );

  expect(updated.status).toBe('in_process');
  expect(updated.productionTasks?.[0]).toEqual(
    expect.objectContaining({
      startedAt: new Date('2026-07-16T14:00:00.000Z'),
      endedAt: null,
      runs: [
        {
          startedAt: new Date('2026-07-16T14:00:00.000Z'),
          endedAt: new Date('2026-07-16T15:00:00.000Z'),
        },
        { startedAt: new Date('2026-07-17T14:00:00.000Z'), endedAt: null },
      ],
    }),
  );
});

test('update rejects a production task run left open before a later run', async () => {
  customerStore.set(CUSTOMER_ID_1, buildCustomer());
  partStore.set(PART_ID_1, buildPart());
  jobStore.set('job-1', {
    _id: 'job-1',
    jobNumber: 1001,
    customer: CUSTOMER_ID_1 as unknown as Customer,
    part: PART_ID_1 as unknown as Part,
    qty: 3,
    status: 'in_process',
    dueDate: null,
    startedOn: new Date('2026-07-16T14:00:00.000Z'),
    completedOn: null,
    customerPo: '',
    priority: 'normal',
    notes: '',
    customerName: 'Acme',
    partNumber: 'PART-100',
    partDescription: 'Widget',
    partRevision: 'A',
    productionTasks: [],
    createdAt: new Date('2026-07-15T00:00:00.000Z'),
    updatedAt: new Date('2026-07-15T00:00:00.000Z'),
  });

  const { default: JobService } = await loadJobService();

  await expect(
    JobService.update(
      {
        _id: 'job-1',
        jobNumber: 1001,
        customer: CUSTOMER_ID_1,
        part: PART_ID_1,
        qty: 3,
        status: 'in_process',
        productionTasks: [
          {
            id: 'task-1',
            machineId: 'machine-1',
            machineName: 'VF-2',
            machineType: 'mill',
            startedAt: new Date('2026-07-16T14:00:00.000Z'),
            endedAt: null,
            runs: [
              { startedAt: new Date('2026-07-16T14:00:00.000Z'), endedAt: null },
              { startedAt: new Date('2026-07-17T14:00:00.000Z'), endedAt: null },
            ],
          },
        ],
      },
      'device-1',
    ),
  ).rejects.toThrow('Production task task-1 run 1 must be ended before a later run.');
});

test('update stores a split shipment schedule and assigns the final remainder qty', async () => {
  customerStore.set(CUSTOMER_ID_1, buildCustomer());
  partStore.set(PART_ID_1, buildPart());
  jobStore.set('job-1', {
    _id: 'job-1',
    jobNumber: 1001,
    customer: CUSTOMER_ID_1 as unknown as Customer,
    part: PART_ID_1 as unknown as Part,
    qty: 120,
    status: 'open',
    dueDate: null,
    startedOn: null,
    completedOn: null,
    customerPo: '',
    priority: 'normal',
    notes: '',
    customerName: 'Acme',
    partNumber: 'PART-100',
    partDescription: 'Widget',
    partRevision: 'A',
    shipmentSchedule: [],
    productionTasks: [],
    createdAt: new Date('2026-07-15T00:00:00.000Z'),
    updatedAt: new Date('2026-07-15T00:00:00.000Z'),
  });

  const { default: JobService } = await loadJobService();
  const updated = await JobService.update(
    {
      _id: 'job-1',
      jobNumber: 1001,
      customer: CUSTOMER_ID_1,
      part: PART_ID_1,
      qty: 120,
      status: 'open',
      shipmentSchedule: [
        {
          shipDate: new Date('2026-08-01T12:00:00.000Z'),
          qty: 40,
          po: 'PO-1',
          lineId: ' 67188 ',
        },
        {
          shipDate: new Date('2026-09-01T12:00:00.000Z'),
          qty: 40,
          po: 'PO-2',
        },
        {
          shipDate: new Date('2026-10-01T12:00:00.000Z'),
          qty: 999,
          po: 'PO-3',
          lineId: '3',
        },
      ],
    },
    'device-1',
  );

  expect(updated.dueDate).toEqual(new Date('2026-08-01T12:00:00.000Z'));
  expect(updated.shipmentSchedule).toEqual([
    {
      shipDate: new Date('2026-08-01T12:00:00.000Z'),
      qty: 40,
      po: 'PO-1',
      lineId: '67188',
    },
    {
      shipDate: new Date('2026-09-01T12:00:00.000Z'),
      qty: 40,
      po: 'PO-2',
      lineId: '',
    },
    {
      shipDate: new Date('2026-10-01T12:00:00.000Z'),
      qty: 40,
      po: 'PO-3',
      lineId: '3',
    },
  ]);
});

test('update rejects split shipment schedules that consume the full qty before the last shipment', async () => {
  customerStore.set(CUSTOMER_ID_1, buildCustomer());
  partStore.set(PART_ID_1, buildPart());
  jobStore.set('job-1', {
    _id: 'job-1',
    jobNumber: 1001,
    customer: CUSTOMER_ID_1 as unknown as Customer,
    part: PART_ID_1 as unknown as Part,
    qty: 120,
    status: 'open',
    dueDate: null,
    startedOn: null,
    completedOn: null,
    customerPo: '',
    priority: 'normal',
    notes: '',
    customerName: 'Acme',
    partNumber: 'PART-100',
    partDescription: 'Widget',
    partRevision: 'A',
    shipmentSchedule: [],
    productionTasks: [],
    createdAt: new Date('2026-07-15T00:00:00.000Z'),
    updatedAt: new Date('2026-07-15T00:00:00.000Z'),
  });

  const module = await loadJobService();

  await expect(
    module.default.update(
      {
        _id: 'job-1',
        jobNumber: 1001,
        customer: CUSTOMER_ID_1,
        part: PART_ID_1,
        qty: 120,
        status: 'open',
        shipmentSchedule: [
          {
            shipDate: new Date('2026-08-01T12:00:00.000Z'),
            qty: 60,
          },
          {
            shipDate: new Date('2026-09-01T12:00:00.000Z'),
            qty: 60,
          },
          {
            shipDate: new Date('2026-10-01T12:00:00.000Z'),
            qty: 1,
          },
        ],
      },
      'device-1',
    ),
  ).rejects.toThrow(
    'Shipment schedule quantities before the final shipment must leave a remainder.',
  );
});

test('update stores recorded shipments and keeps shipped qty within the job quantity', async () => {
  customerStore.set(CUSTOMER_ID_1, buildCustomer());
  partStore.set(PART_ID_1, buildPart());
  jobStore.set('job-1', {
    _id: 'job-1',
    jobNumber: 1001,
    customer: CUSTOMER_ID_1 as unknown as Customer,
    part: PART_ID_1 as unknown as Part,
    qty: 120,
    status: 'open',
    dueDate: null,
    startedOn: null,
    completedOn: null,
    customerPo: '',
    priority: 'normal',
    notes: '',
    customerName: 'Acme',
    partNumber: 'PART-100',
    partDescription: 'Widget',
    partRevision: 'A',
    shipmentSchedule: [],
    shipmentRecords: [],
    productionTasks: [],
    createdAt: new Date('2026-07-15T00:00:00.000Z'),
    updatedAt: new Date('2026-07-15T00:00:00.000Z'),
  });

  const { default: JobService } = await loadJobService();
  const updated = await JobService.update(
    {
      _id: 'job-1',
      jobNumber: 1001,
      customer: CUSTOMER_ID_1,
      part: PART_ID_1,
      qty: 120,
      status: 'open',
      shipmentRecords: [
        {
          id: 'ship-1',
          shippedAt: new Date('2026-08-02T12:00:00.000Z'),
          qty: 40,
          po: 'PO-10',
          lineId: '67188',
        },
        {
          id: 'ship-2',
          shippedAt: new Date('2026-09-05T12:00:00.000Z'),
          qty: 20,
          po: 'PO-11',
        },
      ],
    },
    'device-1',
  );

  expect(updated.shipmentRecords).toEqual([
    {
      id: 'ship-1',
      shippedAt: new Date('2026-08-02T12:00:00.000Z'),
      qty: 40,
      po: 'PO-10',
      lineId: '67188',
    },
    {
      id: 'ship-2',
      shippedAt: new Date('2026-09-05T12:00:00.000Z'),
      qty: 20,
      po: 'PO-11',
      lineId: '',
    },
  ]);
});

test('update rejects recorded shipments that exceed the job quantity', async () => {
  customerStore.set(CUSTOMER_ID_1, buildCustomer());
  partStore.set(PART_ID_1, buildPart());
  jobStore.set('job-1', {
    _id: 'job-1',
    jobNumber: 1001,
    customer: CUSTOMER_ID_1 as unknown as Customer,
    part: PART_ID_1 as unknown as Part,
    qty: 120,
    status: 'open',
    dueDate: null,
    startedOn: null,
    completedOn: null,
    customerPo: '',
    priority: 'normal',
    notes: '',
    customerName: 'Acme',
    partNumber: 'PART-100',
    partDescription: 'Widget',
    partRevision: 'A',
    shipmentSchedule: [],
    shipmentRecords: [],
    productionTasks: [],
    createdAt: new Date('2026-07-15T00:00:00.000Z'),
    updatedAt: new Date('2026-07-15T00:00:00.000Z'),
  });

  const module = await loadJobService();

  await expect(
    module.default.update(
      {
        _id: 'job-1',
        jobNumber: 1001,
        customer: CUSTOMER_ID_1,
        part: PART_ID_1,
        qty: 120,
        status: 'open',
        shipmentRecords: [
          {
            id: 'ship-1',
            shippedAt: new Date('2026-08-02T12:00:00.000Z'),
            qty: 80,
          },
          {
            id: 'ship-2',
            shippedAt: new Date('2026-09-05T12:00:00.000Z'),
            qty: 50,
          },
        ],
      },
      'device-1',
    ),
  ).rejects.toThrow('Recorded shipments cannot exceed the job quantity.');
});

test('update adding a production task moves an open job to in-process', async () => {
  customerStore.set(CUSTOMER_ID_1, buildCustomer());
  partStore.set(PART_ID_1, buildPart());
  jobStore.set('job-1', {
    _id: 'job-1',
    jobNumber: 1001,
    customer: CUSTOMER_ID_1 as unknown as Customer,
    part: PART_ID_1 as unknown as Part,
    qty: 3,
    status: 'open',
    dueDate: null,
    startedOn: null,
    completedOn: null,
    customerPo: '',
    priority: 'normal',
    notes: '',
    customerName: 'Acme',
    partNumber: 'PART-100',
    partDescription: 'Widget',
    partRevision: 'A',
    productionTasks: [],
    createdAt: new Date('2026-07-15T00:00:00.000Z'),
    updatedAt: new Date('2026-07-15T00:00:00.000Z'),
  });

  const { default: JobService } = await loadJobService();
  const updated = await JobService.update(
    {
      _id: 'job-1',
      jobNumber: 1001,
      customer: CUSTOMER_ID_1,
      part: PART_ID_1,
      qty: 3,
      status: 'open',
      productionTasks: [
        {
          id: 'task-1',
          machineId: 'machine-1',
          machineName: 'VF-2',
          machineType: 'mill',
          startedAt: new Date('2026-07-16T14:00:00.000Z'),
          endedAt: null,
        },
      ],
    },
    'device-1',
  );

  expect(updated.status).toBe('in_process');
  expect(updated.startedOn).toBeTruthy();
});

test('update rejects closing a job with open production tasks', async () => {
  customerStore.set(CUSTOMER_ID_1, buildCustomer());
  partStore.set(PART_ID_1, buildPart());
  jobStore.set('job-1', {
    _id: 'job-1',
    jobNumber: 1001,
    customer: CUSTOMER_ID_1 as unknown as Customer,
    part: PART_ID_1 as unknown as Part,
    qty: 3,
    status: 'in_process',
    dueDate: null,
    startedOn: new Date('2026-07-16T14:00:00.000Z'),
    completedOn: null,
    customerPo: '',
    priority: 'normal',
    notes: '',
    customerName: 'Acme',
    partNumber: 'PART-100',
    partDescription: 'Widget',
    partRevision: 'A',
    productionTasks: [
      {
        id: 'task-1',
        machineId: 'machine-1',
        machineName: 'VF-2',
        machineType: 'mill',
        startedAt: new Date('2026-07-16T14:00:00.000Z'),
        endedAt: null,
      },
    ],
    createdAt: new Date('2026-07-15T00:00:00.000Z'),
    updatedAt: new Date('2026-07-15T00:00:00.000Z'),
  });

  const module = await loadJobService();

  await expect(
    module.default.update(
      {
        _id: 'job-1',
        jobNumber: 1001,
        customer: CUSTOMER_ID_1,
        part: PART_ID_1,
        qty: 3,
        status: 'closed',
        productionTasks: [
          {
            id: 'task-1',
            machineId: 'machine-1',
            machineName: 'VF-2',
            machineType: 'mill',
            startedAt: new Date('2026-07-16T14:00:00.000Z'),
            endedAt: null,
          },
        ],
      },
      'device-1',
    ),
  ).rejects.toThrow('All production tasks must be ended before closing the job.');
});

test('update rejects marking a job as machining complete with open production tasks', async () => {
  customerStore.set(CUSTOMER_ID_1, buildCustomer());
  partStore.set(PART_ID_1, buildPart());
  jobStore.set('job-1', {
    _id: 'job-1',
    jobNumber: 1001,
    customer: CUSTOMER_ID_1 as unknown as Customer,
    part: PART_ID_1 as unknown as Part,
    qty: 3,
    status: 'in_process',
    dueDate: null,
    startedOn: new Date('2026-07-16T14:00:00.000Z'),
    completedOn: null,
    customerPo: '',
    priority: 'normal',
    notes: '',
    customerName: 'Acme',
    partNumber: 'PART-100',
    partDescription: 'Widget',
    partRevision: 'A',
    productionTasks: [
      {
        id: 'task-1',
        machineId: 'machine-1',
        machineName: 'VF-2',
        machineType: 'mill',
        startedAt: new Date('2026-07-16T14:00:00.000Z'),
        endedAt: null,
      },
    ],
    createdAt: new Date('2026-07-15T00:00:00.000Z'),
    updatedAt: new Date('2026-07-15T00:00:00.000Z'),
  });

  const module = await loadJobService();

  await expect(
    module.default.update(
      {
        _id: 'job-1',
        jobNumber: 1001,
        customer: CUSTOMER_ID_1,
        part: PART_ID_1,
        qty: 3,
        status: 'machining_complete',
        productionTasks: [
          {
            id: 'task-1',
            machineId: 'machine-1',
            machineName: 'VF-2',
            machineType: 'mill',
            startedAt: new Date('2026-07-16T14:00:00.000Z'),
            endedAt: null,
          },
        ],
      },
      'device-1',
    ),
  ).rejects.toThrow(
    'All production tasks must be ended before marking the job as machining complete.',
  );
});

test('update rejects adding a production task to a closed job', async () => {
  customerStore.set(CUSTOMER_ID_1, buildCustomer());
  partStore.set(PART_ID_1, buildPart());
  jobStore.set('job-1', {
    _id: 'job-1',
    jobNumber: 1001,
    customer: CUSTOMER_ID_1 as unknown as Customer,
    part: PART_ID_1 as unknown as Part,
    qty: 3,
    status: 'closed',
    dueDate: null,
    startedOn: new Date('2026-07-16T14:00:00.000Z'),
    completedOn: new Date('2026-07-16T15:00:00.000Z'),
    customerPo: '',
    priority: 'normal',
    notes: '',
    customerName: 'Acme',
    partNumber: 'PART-100',
    partDescription: 'Widget',
    partRevision: 'A',
    productionTasks: [
      {
        id: 'task-1',
        machineId: 'machine-1',
        machineName: 'VF-2',
        machineType: 'mill',
        startedAt: new Date('2026-07-16T14:00:00.000Z'),
        endedAt: new Date('2026-07-16T15:00:00.000Z'),
      },
    ],
    createdAt: new Date('2026-07-15T00:00:00.000Z'),
    updatedAt: new Date('2026-07-15T00:00:00.000Z'),
  });

  const module = await loadJobService();

  await expect(
    module.default.update(
      {
        _id: 'job-1',
        jobNumber: 1001,
        customer: CUSTOMER_ID_1,
        part: PART_ID_1,
        qty: 3,
        status: 'closed',
        productionTasks: [
          {
            id: 'task-1',
            machineId: 'machine-1',
            machineName: 'VF-2',
            machineType: 'mill',
            startedAt: new Date('2026-07-16T14:00:00.000Z'),
            endedAt: new Date('2026-07-16T15:00:00.000Z'),
          },
          {
            id: 'task-2',
            machineId: 'machine-2',
            machineName: 'ST-20',
            machineType: 'lathe',
            startedAt: new Date('2026-07-16T16:00:00.000Z'),
            endedAt: null,
          },
        ],
      },
      'device-1',
    ),
  ).rejects.toThrow('Cannot add production tasks to a closed job.');
});

test('list filters by status and customer', async () => {
  partStore.set(PART_ID_1, buildPart({ price: 12.5 }));
  partStore.set(
    PART_ID_2,
    buildPart({ _id: PART_ID_2, part: 'PART-200', description: 'Bracket', price: 22 }),
  );

  jobStore.set('job-1', {
    _id: 'job-1',
    jobNumber: 1001,
    customer: CUSTOMER_ID_1 as unknown as Customer,
    part: PART_ID_1 as unknown as Part,
    qty: 3,
    status: 'open',
    dueDate: new Date('2026-07-20T00:00:00.000Z'),
    startedOn: null,
    completedOn: null,
    customerPo: 'PO-1',
    priority: 'normal',
    notes: '',
    customerName: 'Acme',
    partNumber: 'PART-100',
    partDescription: 'Widget',
    partRevision: 'A',
    createdAt: new Date('2026-07-15T00:00:00.000Z'),
    updatedAt: new Date('2026-07-15T00:00:00.000Z'),
  });
  jobStore.set('job-2', {
    _id: 'job-2',
    jobNumber: 1002,
    customer: CUSTOMER_ID_2 as unknown as Customer,
    part: PART_ID_2 as unknown as Part,
    qty: 1,
    status: 'closed',
    dueDate: new Date('2026-07-22T00:00:00.000Z'),
    startedOn: null,
    completedOn: new Date('2026-07-21T00:00:00.000Z'),
    customerPo: 'PO-2',
    priority: 'rush',
    notes: '',
    customerName: 'Bravo',
    partNumber: 'PART-200',
    partDescription: 'Bracket',
    partRevision: 'B',
    createdAt: new Date('2026-07-15T00:00:00.000Z'),
    updatedAt: new Date('2026-07-15T00:00:00.000Z'),
  });

  const { default: JobService } = await loadJobService();
  const response = await JobService.list({
    customer: CUSTOMER_ID_1,
    status: 'open',
  });

  expect(response.total).toBe(1);
  expect(response.totalValue).toBe(37.5);
  expect(response.items.map((job) => job._id)).toEqual(['job-1']);
});

test('list filters by exact job number', async () => {
  partStore.set(PART_ID_1, buildPart({ price: 12.5 }));
  partStore.set(
    PART_ID_2,
    buildPart({ _id: PART_ID_2, part: 'PART-200', description: 'Bracket', price: 22 }),
  );

  jobStore.set('job-1', {
    _id: 'job-1',
    jobNumber: 1001,
    customer: CUSTOMER_ID_1 as unknown as Customer,
    part: PART_ID_1 as unknown as Part,
    qty: 3,
    status: 'open',
    dueDate: new Date('2026-07-20T00:00:00.000Z'),
    startedOn: null,
    completedOn: null,
    customerPo: 'PO-1',
    priority: 'normal',
    notes: '',
    customerName: 'Acme',
    partNumber: 'PART-100',
    partDescription: 'Widget',
    partRevision: 'A',
    createdAt: new Date('2026-07-15T00:00:00.000Z'),
    updatedAt: new Date('2026-07-15T00:00:00.000Z'),
  });
  jobStore.set('job-2', {
    _id: 'job-2',
    jobNumber: 1002,
    customer: CUSTOMER_ID_2 as unknown as Customer,
    part: PART_ID_2 as unknown as Part,
    qty: 1,
    status: 'closed',
    dueDate: new Date('2026-07-22T00:00:00.000Z'),
    startedOn: null,
    completedOn: new Date('2026-07-21T00:00:00.000Z'),
    customerPo: 'PO-2',
    priority: 'rush',
    notes: '',
    customerName: 'Bravo',
    partNumber: 'PART-200',
    partDescription: 'Bracket',
    partRevision: 'B',
    createdAt: new Date('2026-07-15T00:00:00.000Z'),
    updatedAt: new Date('2026-07-15T00:00:00.000Z'),
  });

  const { default: JobService } = await loadJobService();
  const response = await JobService.list({
    jobNumber: 1002,
  });

  expect(response.total).toBe(1);
  expect(response.totalValue).toBe(22);
  expect(response.items.map((job) => job._id)).toEqual(['job-2']);
});

test('list sorts by job number ascending', async () => {
  jobStore.set('job-6', {
    _id: 'job-6',
    jobNumber: 6,
    customer: CUSTOMER_ID_1 as unknown as Customer,
    part: PART_ID_1 as unknown as Part,
    qty: 1,
    status: 'open',
    dueDate: null,
    startedOn: null,
    completedOn: null,
    customerPo: '',
    priority: 'normal',
    notes: '',
    customerName: 'Acme',
    partNumber: 'PART-100',
    partDescription: 'Widget',
    partRevision: 'A',
    createdAt: new Date('2026-07-15T00:00:00.000Z'),
    updatedAt: new Date('2026-07-15T00:00:00.000Z'),
  });
  jobStore.set('job-3', {
    _id: 'job-3',
    jobNumber: 3,
    customer: CUSTOMER_ID_1 as unknown as Customer,
    part: PART_ID_1 as unknown as Part,
    qty: 1,
    status: 'open',
    dueDate: null,
    startedOn: null,
    completedOn: null,
    customerPo: '',
    priority: 'normal',
    notes: '',
    customerName: 'Acme',
    partNumber: 'PART-100',
    partDescription: 'Widget',
    partRevision: 'A',
    createdAt: new Date('2026-07-15T00:00:00.000Z'),
    updatedAt: new Date('2026-07-15T00:00:00.000Z'),
  });
  jobStore.set('job-1', {
    _id: 'job-1',
    jobNumber: 1,
    customer: CUSTOMER_ID_1 as unknown as Customer,
    part: PART_ID_1 as unknown as Part,
    qty: 1,
    status: 'open',
    dueDate: null,
    startedOn: null,
    completedOn: null,
    customerPo: '',
    priority: 'normal',
    notes: '',
    customerName: 'Acme',
    partNumber: 'PART-100',
    partDescription: 'Widget',
    partRevision: 'A',
    createdAt: new Date('2026-07-15T00:00:00.000Z'),
    updatedAt: new Date('2026-07-15T00:00:00.000Z'),
  });

  const { default: JobService } = await loadJobService();
  const response = await JobService.list({
    sort: 'jobNumber',
    order: 'asc',
    limit: 10,
    offset: 0,
  });

  expect(response.items.map((job) => job.jobNumber)).toEqual([1, 3, 6]);
});

test('list finds jobs by a PO or line ID on the job or its shipments, matched whole', async () => {
  const job = (id: string, jobNumber: number, fields: Partial<JobRecord>): JobRecord => ({
    _id: id,
    jobNumber,
    customer: CUSTOMER_ID_1 as unknown as Customer,
    part: PART_ID_1 as unknown as Part,
    qty: 10,
    status: 'open',
    dueDate: null,
    startedOn: null,
    completedOn: null,
    customerPo: '',
    priority: 'normal',
    notes: '',
    customerName: 'Acme',
    partNumber: 'PART-100',
    partDescription: 'Widget',
    partRevision: 'A',
    createdAt: new Date('2026-07-15T00:00:00.000Z'),
    updatedAt: new Date('2026-07-15T00:00:00.000Z'),
    ...fields,
  });
  jobStore.set('job-1', job('job-1', 1, { customerPo: 'PO-77' }));
  jobStore.set(
    'job-2',
    job('job-2', 2, {
      shipmentSchedule: [{ shipDate: '2026-08-01', qty: 10, po: 'po-77', lineId: '3' }],
    }),
  );
  jobStore.set(
    'job-3',
    job('job-3', 3, {
      shipmentRecords: [{ id: 'r1', shippedAt: '2026-08-01', qty: 5, po: 'PO-770', lineId: '30' }],
    }),
  );

  const { default: JobService } = await loadJobService();
  const numbers = async (query: JobListQuery) =>
    (await JobService.list({ ...query, sort: 'jobNumber', order: 'asc' })).items.map(
      (item) => item.jobNumber,
    );

  expect(await numbers({ po: 'PO-77' })).toEqual([1, 2]);
  expect(await numbers({ lineId: '3' })).toEqual([2]);
  expect(await numbers({ po: 'po-77', lineId: '3' })).toEqual([2]);
  expect(await numbers({ lineId: '30' })).toEqual([3]);
});

test('listMachineDashboard flags incomplete cost data for in-process subcomponent jobs', async () => {
  machineStore.set('machine-1', buildMachine());
  partStore.set(
    PART_ID_1,
    buildPart({
      price: 0,
      routing: [{ op: 10, operation: 'Op 10', department: 'other', time: 0 }],
      derived: {
        shopRate: 0,
        directSubComponentCount: 0,
        directParentCount: 1,
        hasIncompleteSubComponentCosts: false,
      },
    }),
  );
  jobStore.set('job-1', {
    _id: 'job-1',
    jobNumber: 1001,
    customer: CUSTOMER_ID_1 as unknown as Customer,
    part: PART_ID_1 as unknown as Part,
    qty: 3,
    status: 'in_process',
    dueDate: null,
    startedOn: new Date('2026-07-15T00:00:00.000Z'),
    completedOn: null,
    customerPo: '',
    priority: 'normal',
    notes: '',
    customerName: 'Acme',
    partNumber: 'PART-100',
    partDescription: 'Widget',
    partRevision: 'A',
    productionTasks: [
      {
        id: 'task-1',
        machineId: 'machine-1',
        machineName: 'VF-2',
        machineType: 'mill',
        startedAt: new Date('2026-07-16T14:00:00.000Z'),
        endedAt: null,
      },
    ],
    createdAt: new Date('2026-07-15T00:00:00.000Z'),
    updatedAt: new Date('2026-07-15T00:00:00.000Z'),
  });

  const { default: JobService } = await loadJobService();
  const response = await JobService.listMachineDashboard();

  expect(response.active).toEqual([
    expect.objectContaining({
      machineId: 'machine-1',
      partId: PART_ID_1,
      partHasIncompleteData: true,
      priority: 'normal',
    }),
  ]);
});

test('listMachineDashboard flags in-process jobs that are not booked on the machine today', async () => {
  machineStore.set('machine-1', buildMachine());
  partStore.set(PART_ID_1, buildPart());
  const inProcessJob = (id: string, jobNumber: number) => ({
    _id: id,
    jobNumber,
    customer: CUSTOMER_ID_1 as unknown as Customer,
    part: PART_ID_1 as unknown as Part,
    qty: 3,
    status: 'in_process' as const,
    dueDate: null,
    startedOn: new Date('2026-07-15T00:00:00.000Z'),
    completedOn: null,
    customerPo: '',
    priority: 'normal' as const,
    notes: '',
    customerName: 'Acme',
    partNumber: 'PART-100',
    partDescription: 'Widget',
    partRevision: 'A',
    productionTasks: [
      {
        id: `task-${id}`,
        machineId: 'machine-1',
        machineName: 'VF-2',
        machineType: 'mill' as const,
        startedAt: new Date('2026-07-16T14:00:00.000Z'),
        endedAt: null,
      },
    ],
    createdAt: new Date('2026-07-15T00:00:00.000Z'),
    updatedAt: new Date('2026-07-15T00:00:00.000Z'),
  });
  jobStore.set('job-1', inProcessJob('job-1', 1001));
  jobStore.set('job-2', inProcessJob('job-2', 1002));
  bookedToday.set('machine-1', { jobId: 'job-1', jobNumber: 1001 });

  const { default: JobService } = await loadJobService();
  const response = await JobService.listMachineDashboard();

  const byJob = new Map(response.active.map((row) => [row.jobId, row]));
  expect(byJob.get('job-1')).toEqual(
    expect.objectContaining({ scheduledJobNumber: 1001, scheduleMismatch: false }),
  );
  expect(byJob.get('job-2')).toEqual(
    expect.objectContaining({ scheduledJobNumber: 1001, scheduleMismatch: true }),
  );

  bookedToday.clear();
  const unbooked = await JobService.listMachineDashboard();
  expect(unbooked.active.every((row) => row.scheduleMismatch)).toBe(true);
});
