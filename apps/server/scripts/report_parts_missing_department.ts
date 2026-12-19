import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { connect, disconnect } from '../src/database/index.js';
import Customer from '../src/database/lib/customer/customer_model.js';
import Part from '../src/database/lib/part/part_model.js';

/**
 * Lists the parts with no routing, or with routing ops that have no department, to backfill by
 * hand: the department filter (Parts, Jobs) goes by the routing's departments, so these parts never
 * show under one. Read-only.
 *
 * An op set to 'Other' counts as having a department. Assemblies are listed too, flagged, since one
 * costed only through its sub-components may rightly have no routing of its own.
 *
 * Writes a CSV to `backups/`: part, revision, description, customer, what is missing, the ops
 * without a department, whether it is an assembly or a sub-component, and a link to the part.
 */

const OUTPUT_DIR = path.join('.', 'backups');
const OUTPUT_PREFIX = 'parts-missing-department';
const PART_URL = 'https://app.bkmachine.net/parts/database/';

/** A HYPERLINK formula, so the link opens from Excel, Google Sheets and LibreOffice. */
function partLink(id: string) {
  const url = `${PART_URL}${id}?tab=cost`;
  return `=HYPERLINK("${url}","${url}")`;
}

function createOutputPath() {
  const timestamp = new Date()
    .toISOString()
    .replace('T', '-')
    .replace(/\..+/, '')
    .replaceAll(':', '-');
  mkdirSync(OUTPUT_DIR, { recursive: true });
  return path.join(OUTPUT_DIR, `${OUTPUT_PREFIX}-${timestamp}.csv`);
}

function escapeCsvCell(value: string) {
  return /[",\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

interface RawPart {
  _id: unknown;
  part?: string;
  revision?: string | null;
  description?: string;
  customer?: unknown;
  routing?: RoutingOperation[] | null;
  subComponentIds?: unknown[] | null;
  derived?: { directParentCount?: number | null } | null;
}

function opLabel(operation: RoutingOperation) {
  return `OP${operation.op}${operation.operation?.trim() ? ` ${operation.operation.trim()}` : ''}`;
}

async function main() {
  await connect();

  try {
    const [parts, customers] = await Promise.all([
      Part.collection
        .find(
          {},
          {
            projection: {
              part: 1,
              revision: 1,
              description: 1,
              customer: 1,
              routing: 1,
              subComponentIds: 1,
              derived: 1,
            },
          },
        )
        .toArray() as unknown as Promise<RawPart[]>,
      Customer.find({}, { name: 1 }).lean(),
    ]);
    const customerNames = new Map(customers.map((each) => [String(each._id), each.name ?? '']));

    const rows = parts.flatMap((part) => {
      const routing = part.routing ?? [];
      const noDepartment = routing.filter((operation) => !operation.department?.trim());
      if (routing.length && !noDepartment.length) return [];
      const missing = !routing.length
        ? 'no routing'
        : noDepartment.length === routing.length
          ? 'no department on any op'
          : 'no department on some ops';
      const kind = [
        part.subComponentIds?.length ? 'assembly' : '',
        Number(part.derived?.directParentCount) > 0 ? 'sub-component' : '',
      ]
        .filter(Boolean)
        .join(', ');
      return [
        {
          id: String(part._id),
          part: part.part ?? '',
          revision: part.revision ?? '',
          description: part.description ?? '',
          customer: customerNames.get(String(part.customer)) ?? '',
          missing,
          ops: noDepartment.map(opLabel).join('; '),
          kind,
        },
      ];
    });

    rows.sort(
      (left, right) =>
        left.customer.localeCompare(right.customer) ||
        left.part.localeCompare(right.part, undefined, { numeric: true }),
    );

    const lines = [
      [
        'part',
        'revision',
        'description',
        'customer',
        'missing',
        'opsWithoutDepartment',
        'kind',
        'link',
      ].join(','),
      ...rows.map((row) =>
        [
          row.part,
          row.revision,
          row.description,
          row.customer,
          row.missing,
          row.ops,
          row.kind,
          partLink(row.id),
        ]
          .map(escapeCsvCell)
          .join(','),
      ),
    ];

    const outputPath = createOutputPath();
    writeFileSync(outputPath, `${lines.join('\n')}\n`, 'utf-8');

    const count = (label: string) => rows.filter((row) => row.missing === label).length;
    console.log(`${rows.length} of ${parts.length} parts are missing a department or routing:`);
    console.log(`  no routing: ${count('no routing')}`);
    console.log(`  no department on any op: ${count('no department on any op')}`);
    console.log(`  no department on some ops: ${count('no department on some ops')}`);
    console.log(`Saved report to ${path.resolve(outputPath)}`);
  } finally {
    await disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
