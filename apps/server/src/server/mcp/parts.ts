import type { McpServer } from '@modelcontextprotocol/server';
import { routingDepartmentLabel } from '@repo/utilities/parts';
import * as z from 'zod';
import Departments from '../../database/lib/department/department_service.js';
import Parts from '../../database/lib/part/part_service.js';
import PartNotes from '../../database/lib/part_note/part_note_service.js';
import mongoObjectId from '../../utilities/mongoObjectId.js';
import { findCustomerId, findDepartmentId, jsonResult, PageInput, pageResult } from './utils.js';

const FindPartsInput = z.object({
  search: z
    .string()
    .optional()
    .describe('Case-insensitive text matched against the part number and description.'),
  customer: z
    .string()
    .optional()
    .describe("Customer name, or enough of it to match only one customer's name."),
  department: z
    .string()
    .optional()
    .describe(
      'Only parts with a routing op in this department, by name or enough of it to match only one.',
    ),
  location: z.string().optional().describe('Storage location, matched exactly.'),
  position: z.string().optional().describe('Position within the location, matched exactly.'),
  includeSubcomponents: z
    .boolean()
    .default(true)
    .describe('Include parts that are only used inside assemblies.'),
  sort: z
    .enum(['part', 'description', 'customer.name', 'shopRate', 'price', 'stock', 'location'])
    .default('part'),
  order: z.enum(['asc', 'desc']).default('asc'),
  ...PageInput,
});

const GetPartInput = z.object({
  partId: mongoObjectId.describe('Part id from find_parts, or a job.'),
});

function toPartSummary(part: PartListItem) {
  return {
    id: part._id.toString(),
    part: part.part,
    revision: part.revision || null,
    description: part.description,
    customer: part.customer?.name ?? null,
    stock: part.stock,
    location: part.location || null,
    position: part.position || null,
    price: part.price,
    shopRate: part.derived?.shopRate ?? 0,
    isAssembly: part.hasSubComponents,
    isSubComponent: part.isSubComponent,
  };
}

function toRelatedPart({ part, qty }: PartRelationItem) {
  return { id: part._id.toString(), part: part.part, description: part.description, qty };
}

export default function registerPartTools(server: McpServer): void {
  server.registerTool(
    'find_parts',
    {
      title: 'Find parts',
      description:
        'Search the parts the shop makes for customers. Results are summaries with the part id; use get_part for routing and cycle times, material and costs. price is the sale price per part and shopRate the earnings in $/hour after material.',
      inputSchema: FindPartsInput,
      annotations: { readOnlyHint: true },
    },
    async ({ customer, department, ...filters }) => {
      const page = await Parts.list({
        ...filters,
        customer: customer ? await findCustomerId(customer) : undefined,
        departments: department ? await findDepartmentId(department) : undefined,
      });
      return pageResult('parts', page, toPartSummary);
    },
  );

  server.registerTool(
    'get_part',
    {
      title: 'Get part',
      description:
        "A part's full details: customer, stock and location, sale price, material and how it is cut, routing (operations in run order with op number, department and cycle minutes; ops flagged noCycleTime are not costed), additional costs, the assemblies it is used in, its sub-components, and the notes left on it (critical ones first). costs gives the per-part material cost, total cycle minutes and shop rate ($/hour after material), counting sub-components. Lengths are in inches.",
      inputSchema: GetPartInput,
      annotations: { readOnlyHint: true },
    },
    async ({ partId }) => {
      const [part, costs, relations, departmentNameById, notes] = await Promise.all([
        Parts.findById(partId),
        Parts.getCostSummary(partId),
        Parts.listRelations(partId),
        Departments.getNameById(),
        PartNotes.listByPart(partId),
      ]);
      if (!part) throw new Error(`No part with id ${partId}.`);

      const material = part.material;
      return jsonResult({
        id: part._id.toString(),
        part: part.part,
        revision: part.revision || null,
        description: part.description,
        customer: part.customer
          ? { id: part.customer._id.toString(), name: part.customer.name }
          : null,
        stock: part.stock,
        location: part.location || null,
        position: part.position || null,
        price: part.price,
        productLink: part.productLink || null,
        partFilesPath: part.partFilesPath || null,
        material: material
          ? {
              id: material._id.toString(),
              description: material.description,
              kind: material.kind ?? 'stock',
              costPerFoot: material.costPerFoot,
              costPerPiece: material.costPerPiece,
              barLength: material.length,
            }
          : null,
        customerSuppliedMaterial: Boolean(part.customerSuppliedMaterial),
        materialCutType: part.materialCutType,
        materialLength: part.materialLength,
        blanksPerPart: part.blanksPerPart,
        barLength: part.barLength,
        remnantLength: part.remnantLength,
        routing: (part.routing || []).map((operation) => ({
          op: operation.op,
          operation: operation.operation,
          department: routingDepartmentLabel(operation.department, departmentNameById) || null,
          minutes: operation.noCycleTime ? null : operation.time,
          noCycleTime: Boolean(operation.noCycleTime),
        })),
        additionalCosts: part.additionalCosts.map(({ name, cost, url }) => ({
          name,
          cost,
          url: url || null,
        })),
        costs,
        subComponents: relations.subComponents.map(toRelatedPart),
        usedInAssemblies: relations.parents.map(toRelatedPart),
        // Critical notes first, as the part page shows them; then the latest.
        notes: [...notes]
          .sort(
            (left, right) =>
              Number(right.priority === 'critical') - Number(left.priority === 'critical'),
          )
          .map((note) => ({
            text: note.text,
            critical: note.priority === 'critical',
            by: note.updatedByDisplayName || note.createdByDisplayName,
            // Set by the schema's timestamps, which its type leaves out.
            updatedAt: (note.get('updatedAt') as Date | undefined) ?? null,
          })),
        createdAt: part.createdAt,
      });
    },
  );
}
