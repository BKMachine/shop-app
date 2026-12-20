import type { McpServer } from '@modelcontextprotocol/server';
import {
  decodeIsoMaterialValue,
  isoMaterialGroups,
  isoMaterialStateLabels,
} from '@repo/utilities/materials';
import { DEFAULT_BUSINESS_TIME_ZONE } from '@repo/utilities/time';
import { getOrderQty, isManualOrderQty } from '@repo/utilities/tools';
import { DateTime } from 'luxon';
import * as z from 'zod';
import type { ToolPopulatedDoc } from '../../database/lib/tool/tool_model.js';
import Tools from '../../database/lib/tool/tool_service.js';
import ToolUse from '../api/services/audits_service.js';
import { summarizeToolUse } from './tool_use_summary.js';
import { dayKey, jsonResult, PageInput, pageResult } from './utils.js';

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

const cents = (dollars: number) => Math.round(dollars * 100) / 100;

const isoCodes = isoMaterialGroups.map((group) => group.code);
const isoLegend = isoMaterialGroups.map((group) => `${group.code} ${group.label}`).join(', ');

const FindCuttingToolsInput = z.object({
  search: z
    .string()
    .optional()
    .describe(
      'Case-insensitive text matched against the description, item number, barcode and coating.',
    ),
  category: z.enum(['milling', 'turning', 'swiss', 'other']).optional(),
  toolType: z
    .string()
    .optional()
    .describe('Tool type, e.g. "End Mill", matched exactly (case-insensitive).'),
  isoMaterial: z
    .enum(isoCodes)
    .optional()
    .describe(`Only tools rated for this ISO material group: ${isoLegend}.`),
  cuttingDia: z
    .number()
    .positive()
    .optional()
    .describe(
      'Cutting diameter in inches. Matches diameters that start with these digits, so 0.5 also matches 0.5625.',
    ),
  minFluteLength: z.number().positive().optional().describe('Minimum flute length in inches.'),
  location: z.string().optional().describe('Storage location, matched exactly.'),
  position: z.string().optional().describe('Position within the location, matched exactly.'),
  lowStock: z
    .boolean()
    .optional()
    .describe('Only tools whose stock is at or below their reorder threshold.'),
  sort: z
    .enum(['description', 'vendor.name', 'item', 'stock', 'toolType', 'flutes', 'cost', 'location'])
    .default('description'),
  order: z.enum(['asc', 'desc']).default('asc'),
  ...PageInput,
});

function toToolSummary(tool: ToolPopulatedDoc) {
  const isoStates = decodeIsoMaterialValue(tool.isoMaterials);
  return {
    id: tool._id.toString(),
    description: tool.description,
    item: tool.item || null,
    barcode: tool.barcode || null,
    otherBarcodes: tool.barcodes?.length ? tool.barcodes : [],
    category: tool.category,
    toolType: tool.toolType || null,
    cuttingDia: tool.cuttingDia ?? null,
    fluteLength: tool.fluteLength ?? null,
    flutes: tool.flutes ?? null,
    coating: tool.coating || null,
    isoMaterials: Object.fromEntries(
      isoCodes
        .filter((code) => isoStates[code] > 0)
        .map((code) => [code, isoMaterialStateLabels[isoStates[code]]]),
    ),
    stock: tool.stock,
    stockLastUpdatedAt: tool.stockLastUpdatedAt ?? null,
    reorderThreshold: tool.reorderThreshold,
    reorderQty: tool.reorderQty,
    autoReorder: tool.autoReorder,
    manualOrderQty: tool.manualOrderQty ?? 0,
    onOrder: tool.onOrder,
    orderedOn: tool.orderedOn ?? null,
    location: tool.location || null,
    position: tool.position || null,
    cost: tool.cost,
    vendor: tool.vendor?.name ?? null,
    supplier: tool.supplier?.name ?? null,
    productLink: tool.productLink || null,
    techDataLink: tool.techDataLink || null,
    orderLink: tool.orderLink || null,
  };
}

const ToolUseInput = z.object({
  from: dayKey
    .optional()
    .describe('First shop day, YYYY-MM-DD. Defaults to 30 days before `to`, counting both.'),
  to: dayKey.optional().describe('Last shop day, YYYY-MM-DD, included. Defaults to today.'),
  category: z.enum(['milling', 'turning', 'swiss', 'other']).optional(),
  toolType: z
    .string()
    .optional()
    .describe('Tool type, e.g. "End Mill", matched exactly (case-insensitive).'),
  search: z
    .string()
    .optional()
    .describe('Case-insensitive text matched against the item number and description.'),
  groupBy: z
    .enum(['tool', 'toolType', 'category', 'day', 'week', 'month'])
    .default('tool')
    .describe(
      'tool: each tool; toolType, category: each of those; day, week (from Monday), month: over time, oldest first.',
    ),
  sort: z
    .enum(['costOut', 'unitsOut'])
    .default('costOut')
    .describe('For tool, toolType and category: by what the tools taken cost, or how many.'),
  ...PageInput,
});

const ToolReorderInput = z.object({
  includeOrdered: z
    .boolean()
    .default(true)
    .describe('Include tools already marked On Order. false gives only what still needs ordering.'),
  vendor: z
    .string()
    .optional()
    .describe('Only tools whose vendor (brand) name contains this, case-insensitive.'),
});

function toReorderItem(tool: ToolPopulatedDoc) {
  const orderQty = getOrderQty(tool);
  return {
    id: tool._id.toString(),
    item: tool.item || null,
    description: tool.description,
    vendor: tool.vendor?.name ?? null,
    supplier: tool.supplier?.name ?? null,
    stock: tool.stock,
    reorderThreshold: tool.reorderThreshold,
    autoReorder: tool.autoReorder,
    orderQty,
    manualOrderQty: isManualOrderQty(tool),
    unitCost: tool.cost,
    cost: cents((Number(tool.cost) || 0) * orderQty),
    onOrder: tool.onOrder,
    orderedOn: tool.orderedOn ?? null,
    orderLink: tool.orderLink || null,
    productLink: tool.productLink || null,
    location: tool.location || null,
    position: tool.position || null,
  };
}

export default function registerToolingTools(server: McpServer): void {
  server.registerTool(
    'find_cutting_tools',
    {
      title: 'Find cutting tools',
      description: `Search the shop's cutting tool inventory (end mills, drills, inserts, ...): specs, stock on hand, reorder settings, where each is stored, cost and vendor. Sizes are in inches. isoMaterials lists the ISO material groups a tool is rated for (${isoLegend}) as Acceptable or Recommended.`,
      inputSchema: FindCuttingToolsInput,
      annotations: { readOnlyHint: true },
    },
    async ({ cuttingDia, minFluteLength, ...filters }) => {
      const page = await Tools.list({
        ...filters,
        cuttingDia: cuttingDia?.toString(),
        minFluteLength: minFluteLength?.toString(),
      });
      return pageResult('tools', page, toToolSummary);
    },
  );

  server.registerTool(
    'get_tool_use',
    {
      title: 'Get tool use',
      description:
        "The Tooling report: cutting tools taken out of stock and put back over a range of shop days, with what they cost (each unit at the tool's cost when it was taken). Group it by tool, tool type or category to see where the tooling money goes, or by day, week or month to see it over time. Changes of 10,000 units or more are left out as data-entry mistakes. A recount that lowers stock counts as taken, so check get_stock_history before reading much into one big change. totals covers the whole range, not only this page; rank_stock_changes ranks the same changes by count instead of cost.",
      inputSchema: ToolUseInput,
      annotations: { readOnlyHint: true },
    },
    async ({ from, to, category, toolType, search, groupBy, sort, limit, offset }) => {
      const last = to ?? DateTime.now().setZone(DEFAULT_BUSINESS_TIME_ZONE).toISODate() ?? '';
      const first = from ?? DateTime.fromISO(last).minus({ days: 29 }).toISODate() ?? last;
      if (first > last) throw new Error('from must not be after to.');

      const text = search?.trim().toLowerCase();
      const type = toolType?.trim().toLowerCase();
      const rows = (await ToolUse.toolUseByDay(first, last)).filter(
        (row) =>
          (!category || row.category === category) &&
          (!type || row.toolType.toLowerCase() === type) &&
          (!text ||
            row.item.toLowerCase().includes(text) ||
            row.description.toLowerCase().includes(text)),
      );
      const summary = summarizeToolUse(rows, groupBy, sort);
      const page = summary.rows.slice(offset, offset + limit);
      const nextOffset = offset + page.length;
      return jsonResult({
        from: first,
        to: last,
        groupBy,
        totals: summary.totals,
        total: summary.rows.length,
        nextOffset: nextOffset < summary.rows.length ? nextOffset : null,
        rows: page,
      });
    },
  );

  server.registerTool(
    'get_tool_reorder_list',
    {
      title: 'Get tool reorder list',
      description:
        'The Reorder list from Reports: tools with Auto Reorder on whose stock is at or below the reorder threshold, and tools given a manual order qty. orderQty is the larger of the two (manualOrderQty says the manual qty set it) and cost is orderQty at the unit cost. onOrder marks tools already ordered; the reorder email every Monday lists the rest. As in the app, only tools with both a vendor and a supplier are listed. Sorted by vendor, then item.',
      inputSchema: ToolReorderInput,
      annotations: { readOnlyHint: true },
    },
    async ({ includeOrdered, vendor }) => {
      const search = vendor?.trim().toLowerCase();
      const items = (await Tools.getReorders())
        .filter((tool) => !search || (tool.vendor?.name ?? '').toLowerCase().includes(search))
        .map(toReorderItem)
        .sort(
          (left, right) =>
            collator.compare(left.vendor ?? '', right.vendor ?? '') ||
            collator.compare(left.item ?? '', right.item ?? ''),
        );
      const notOrdered = items.filter((item) => !item.onOrder);
      const sum = (list: typeof items) => cents(list.reduce((total, item) => total + item.cost, 0));

      return jsonResult({
        totals: {
          tools: items.length,
          cost: sum(items),
          notYetOrdered: { tools: notOrdered.length, cost: sum(notOrdered) },
        },
        tools: includeOrdered ? items : notOrdered,
      });
    },
  );
}
