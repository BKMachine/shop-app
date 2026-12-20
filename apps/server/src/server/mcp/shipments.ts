import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod';
import Shipments from '../../database/lib/shipment/shipment_service.js';
import { dateFormat, findCustomerId, PageInput, pageResult, parseRange } from './utils.js';

const FindShipmentsInput = z.object({
  customer: z
    .string()
    .optional()
    .describe("Customer name, or enough of it to match only one customer's name."),
  search: z
    .string()
    .optional()
    .describe(
      'Case-insensitive text matched against the order number, tracking number, carrier, notes, and customer and shipper names.',
    ),
  from: z.string().optional().describe(`Shipped at or after this time, as ${dateFormat}.`),
  to: z
    .string()
    .optional()
    .describe(`Shipped at or before this time, as ${dateFormat}; a date alone covers that day.`),
  ...PageInput,
});

function nameOf(value: unknown): string | null {
  return value && typeof value === 'object' && 'name' in value ? String(value.name) : null;
}

function toShipment(shipment: Shipment) {
  return {
    id: String(shipment._id),
    shippedAt: shipment.shippedAt,
    customer: nameOf(shipment.customer),
    shipper: nameOf(shipment.shipper),
    orderNumber: shipment.orderNumber || null,
    carrier: shipment.carrier || null,
    trackingNumber: shipment.trackingNumber || null,
    notes: shipment.notes || null,
    photos: shipment.imageIds?.length ?? 0,
  };
}

export default function registerShipmentTools(server: McpServer): void {
  server.registerTool(
    'find_shipments',
    {
      title: 'Find shipments',
      description:
        "The shipment archive: each shipment that went out, newest first, with its customer, the shipper it went through, order number, carrier, tracking number, notes and how many photos were taken of it. It doesn't say which jobs or quantities went in it; get_job has each job's shipments with qty, PO and line ID.",
      inputSchema: FindShipmentsInput,
      annotations: { readOnlyHint: true },
    },
    async ({ customer, search, from, to, limit, offset }) => {
      const { fromDate, toDate } = parseRange(from, to);
      const page = await Shipments.list({
        customer: customer ? await findCustomerId(customer) : undefined,
        search,
        from: fromDate?.toISOString(),
        to: toDate?.toISOString(),
        limit,
        offset,
      });
      return pageResult('shipments', page, toShipment);
    },
  );
}
