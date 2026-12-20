import type { McpServer } from '@modelcontextprotocol/server';
import { allocateShipments } from '@repo/utilities/jobs';
import * as z from 'zod';
import Jobs from '../../database/lib/job/job_service.js';
import { getEntityIdOrNull } from '../../utilities/entities.js';
import mongoObjectId from '../../utilities/mongoObjectId.js';
import { listJobBookings } from './schedule.js';
import {
  findCustomerId,
  findDepartmentId,
  jsonResult,
  PageInput,
  pageResult,
  parseRange,
} from './utils.js';

const statusDescription =
  'open (not started), in_process (on a machine), machining_complete (waiting to ship), closed';

const FindJobsInput = z.object({
  search: z
    .string()
    .optional()
    .describe(
      'Case-insensitive text matched against the customer PO, customer name, part number, description, revision and notes; a number also matches the job number.',
    ),
  status: z
    .enum(['open', 'in_process', 'machining_complete', 'closed', 'not_closed'])
    .optional()
    .describe(`Job status: ${statusDescription}. not_closed is every status but closed.`),
  customer: z
    .string()
    .optional()
    .describe("Customer name, or enough of it to match only one customer's name."),
  partId: mongoObjectId.optional().describe('Only jobs for this part (id from find_parts).'),
  department: z
    .string()
    .optional()
    .describe(
      'Only jobs whose part has a routing op in this department, by name or enough of it to match only one.',
    ),
  po: z
    .string()
    .optional()
    .describe(
      "A customer PO, matched whole (any case) against the job's PO and the POs on its planned and recorded shipments.",
    ),
  lineId: z
    .string()
    .optional()
    .describe(
      'A PO line ID, matched whole (any case) against the line IDs on the planned and recorded shipments. Give po too when line numbers repeat across POs.',
    ),
  dueAfter: z.string().optional().describe('Due on or after this date, YYYY-MM-DD.'),
  dueBefore: z.string().optional().describe('Due on or before this date, YYYY-MM-DD.'),
  sort: z
    .enum([
      'jobNumber',
      'dueDate',
      'completedOn',
      'partNumber',
      'customerName',
      'customerPo',
      'qty',
      'status',
      'priority',
    ])
    .default('jobNumber'),
  order: z.enum(['asc', 'desc']).default('desc'),
  ...PageInput,
});

const GetJobInput = z
  .object({
    jobNumber: z.number().int().positive().optional(),
    jobId: mongoObjectId.optional(),
  })
  .refine((input) => (input.jobNumber === undefined) !== (input.jobId === undefined), {
    message: 'Provide exactly one of jobNumber or jobId.',
  });

// Job dates (due, started, shipped, ...) are calendar days, saved at or near midnight UTC, so
// they're compared and reported as UTC dates rather than times.
function toCalendarDate(value: string | Date | null | undefined): string | null {
  return value ? new Date(value).toISOString().slice(0, 10) : null;
}

function sumQty(entries: { qty: number }[] | undefined) {
  return (entries ?? []).reduce((total, entry) => total + (Number(entry.qty) || 0), 0);
}

function toJobSummary(job: Job) {
  return {
    id: job._id.toString(),
    jobNumber: job.jobNumber,
    status: job.status,
    priority: job.priority ?? 'normal',
    customer: job.customerName || null,
    partId: getEntityIdOrNull(job.part),
    partNumber: job.partNumber || null,
    partRevision: job.partRevision || null,
    partDescription: job.partDescription || null,
    qty: job.qty,
    actualProductionQty: job.actualProductionQty ?? null,
    shippedQty: sumQty(job.shipmentRecords),
    customerPo: job.customerPo || null,
    dueDate: toCalendarDate(job.dueDate),
    startedOn: toCalendarDate(job.startedOn),
    completedOn: toCalendarDate(job.completedOn),
    runningOn: (job.productionTasks ?? [])
      .filter((task) => !task.endedAt)
      .map((task) => task.machineName),
  };
}

export default function registerJobTools(server: McpServer): void {
  server.registerTool(
    'find_jobs',
    {
      title: 'Find jobs',
      description: `Search production jobs: a quantity of one part made for a customer order. Statuses are ${statusDescription}. A customer's PO and PO line ID find the job they belong to (po, lineId). Results are summaries; use get_job for shipments, machine time and notes. totalValue is quantity times part price over every matching job.`,
      inputSchema: FindJobsInput,
      annotations: { readOnlyHint: true },
    },
    async ({ customer, partId, department, dueAfter, dueBefore, ...filters }) => {
      const { fromDate, toDate } = parseRange(
        dueAfter,
        dueBefore,
        ['dueAfter', 'dueBefore'],
        'utc',
      );
      const page = await Jobs.list({
        ...filters,
        customer: customer ? await findCustomerId(customer) : undefined,
        departments: department ? await findDepartmentId(department) : undefined,
        part: partId,
        dueAfter: fromDate?.toISOString(),
        dueBefore: toDate?.toISOString(),
      });
      return pageResult('jobs', page, toJobSummary, { totalValue: page.totalValue });
    },
  );

  server.registerTool(
    'get_job',
    {
      title: 'Get job',
      description:
        "A job's full details: the summary fields plus notes, material ordered and on-hand dates, the shipment plan and the shipments made, the machines it ran on (each task's routing op, its runs' start and end times, and the parts each machine cycle made, partsPerCycle, from the setup), and its bookings on the machine schedule (as find_bookings gives them). A task or run with no end is still running. Shipments carry the customer's PO and PO line ID. Each plan row has shippedQty and remainingQty, and each shipment lists the plan rows it filled (fillsRows), filled as the job's Shipments tab does: a shipment with a line ID fills the row with that line ID first, everything else fills rows in plan order. Job dates are calendar dates (YYYY-MM-DD); machine run times are timestamps.",
      inputSchema: GetJobInput,
      annotations: { readOnlyHint: true },
    },
    async ({ jobNumber, jobId }) => {
      const job = jobId
        ? ((await Jobs.findById(jobId))?.toObject() as Job | undefined)
        : (await Jobs.list({ jobNumber, limit: 1 })).items[0];
      if (!job) throw new Error(`No job ${jobNumber ?? jobId}.`);
      const bookings = await listJobBookings(job._id.toString());
      const schedule = job.shipmentSchedule ?? [];
      const records = job.shipmentRecords ?? [];
      // As on the job's Shipments tab, a plan of one row carries the whole job qty.
      const plannedQty = (qty: number) =>
        schedule.length <= 1 ? Number(job.qty) || 0 : Number(qty) || 0;
      const allocation = allocateShipments(
        schedule.map((entry) => ({ ...entry, qty: plannedQty(entry.qty) })),
        records.map((record) => ({ ...record, qty: Number(record.qty) || 0 })),
      );

      return jsonResult({
        ...toJobSummary(job),
        notes: job.notes || null,
        materialOrderedOn: toCalendarDate(job.materialOrderedOn),
        materialOnHandOn: toCalendarDate(job.materialOnHandOn),
        shipmentSchedule: schedule.map(({ shipDate, qty, po, lineId }, index) => {
          const shippedQty = allocation.shippedQtys[index] ?? 0;
          return {
            row: index + 1,
            shipDate: toCalendarDate(shipDate),
            qty: plannedQty(qty),
            po: po || null,
            lineId: lineId || null,
            shippedQty,
            remainingQty: Math.max(plannedQty(qty) - shippedQty, 0),
          };
        }),
        shipments: records.map(({ shippedAt, qty, po, lineId }, index) => ({
          shippedOn: toCalendarDate(shippedAt),
          qty,
          po: po || null,
          lineId: lineId || null,
          fillsRows: (allocation.recordRows[index] ?? []).map((row) => row + 1),
        })),
        machineTime: (job.productionTasks ?? []).map((task) => ({
          machine: task.machineName,
          machineType: task.machineType,
          op: task.op ?? null,
          operation: task.operation || null,
          partsPerCycle: task.partsPerCount ?? 1,
          startedAt: task.startedAt,
          endedAt: task.endedAt ?? null,
          runs: (task.runs ?? []).map(({ startedAt, endedAt }) => ({
            startedAt,
            endedAt: endedAt ?? null,
          })),
        })),
        bookings,
        createdAt: job.createdAt,
      });
    },
  );
}
