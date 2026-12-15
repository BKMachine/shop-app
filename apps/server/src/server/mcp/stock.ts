import type { McpServer } from '@modelcontextprotocol/server';
import { Types } from 'mongoose';
import * as z from 'zod';
import Audits, {
  type StockItemType,
  type StockRankItem,
} from '../../database/lib/audit/audit_service.js';
import PartModel from '../../database/lib/part/part_model.js';
import ToolModel from '../../database/lib/tool/tool_model.js';
import mongoObjectId from '../../utilities/mongoObjectId.js';
import { dateFormat, findCustomerId, jsonResult, PageInput, parseRange } from './utils.js';

const itemType = z
  .enum(['part', 'tool'])
  .describe(
    'part: the parts made for customers (find_parts); tool: cutting tools in the tool crib (find_cutting_tools).',
  );

const RangeInput = {
  from: z
    .string()
    .optional()
    .describe(`Changes at or after this time, as ${dateFormat}. Omit for all recorded history.`),
  to: z
    .string()
    .optional()
    .describe(
      `Changes at or before this time, as ${dateFormat}; a date alone covers that whole day. Omit for up to now.`,
    ),
  maxChange: z
    .number()
    .int()
    .positive()
    .default(10_000)
    .describe(
      'A change of this many units or more is taken as a data-entry mistake (such as a barcode scanned into the stock field) and left out of the unit totals and change counts; outliers counts them. Raise it only if a real stock change could be this large.',
    ),
};

const RankStockChangesInput = z.object({
  itemType,
  ...RangeInput,
  customer: z
    .string()
    .optional()
    .describe("Parts only: customer name, or enough of it to match only one customer's name."),
  sort: z
    .enum(['unitsMoved', 'unitsOut', 'unitsIn', 'changes', 'net', 'lastChangedAt'])
    .default('unitsMoved')
    .describe(
      'unitsOut: units taken out of stock (tools used, parts shipped or pulled); unitsIn: units added (tools received, parts made); unitsMoved: both together; changes: how many times the stock was changed; net: units in minus out; lastChangedAt: most recently changed.',
    ),
  order: z.enum(['asc', 'desc']).default('desc'),
  ...PageInput,
});

const GetStockHistoryInput = z.object({
  itemType,
  id: mongoObjectId.describe('Part id from find_parts, or tool id from find_cutting_tools.'),
  ...RangeInput,
  limit: z.number().int().min(1).max(200).default(50),
  offset: z.number().int().min(0).default(0),
});

type ItemInfo = Record<string, unknown> & { currentStock: number | null };

function snapshotCustomerName(customer: unknown): string | null {
  if (customer && typeof customer === 'object' && 'name' in customer) {
    return String(customer.name);
  }
  return null;
}

// Each item as it is now. An item deleted since its stock changed is described from its last
// audit, with deleted: true and no current stock.
async function describeItems(
  type: StockItemType,
  items: Pick<StockRankItem, 'itemId' | 'snapshot'>[],
): Promise<Map<string, ItemInfo>> {
  const ids = items.map((item) => new Types.ObjectId(item.itemId));
  const described = new Map<string, ItemInfo>();

  if (type === 'part') {
    const parts = await PartModel.find(
      { _id: { $in: ids } },
      'part revision description stock price location position customer',
    )
      .populate<{ customer: { name: string } | null }>('customer', 'name')
      .lean();
    const byId = new Map(parts.map((part) => [part._id.toString(), part]));
    for (const { itemId, snapshot } of items) {
      const part = byId.get(itemId);
      described.set(
        itemId,
        part
          ? {
              part: part.part,
              revision: part.revision || null,
              description: part.description,
              customer: part.customer?.name ?? null,
              location: part.location || null,
              position: part.position || null,
              price: part.price,
              currentStock: part.stock,
            }
          : {
              part: snapshot.part ?? null,
              description: snapshot.description ?? null,
              customer: snapshotCustomerName(snapshot.customer),
              deleted: true,
              currentStock: null,
            },
      );
    }
    return described;
  }

  const tools = await ToolModel.find(
    { _id: { $in: ids } },
    'description item toolType category location position cost stock reorderThreshold',
  ).lean();
  const byId = new Map(tools.map((tool) => [tool._id.toString(), tool]));
  for (const { itemId, snapshot } of items) {
    const tool = byId.get(itemId);
    described.set(
      itemId,
      tool
        ? {
            description: tool.description,
            item: tool.item || null,
            toolType: tool.toolType || null,
            category: tool.category,
            location: tool.location || null,
            position: tool.position || null,
            cost: tool.cost,
            reorderThreshold: tool.reorderThreshold,
            currentStock: tool.stock,
          }
        : {
            description: snapshot.description ?? null,
            item: snapshot.item ?? null,
            deleted: true,
            currentStock: null,
          },
    );
  }
  return described;
}

export default function registerStockTools(server: McpServer): void {
  server.registerTool(
    'rank_stock_changes',
    {
      title: 'Rank stock changes',
      description:
        "Ranks parts or cutting tools by how their stock changed over a time range, from the shop's edit history: which tools get used the most, which parts move the most, what was restocked. Each item has its unit totals in and out, its number of stock changes and when it first and last changed in the range; totals covers every item that changed, not only this page. outliers counts changes left out as data-entry mistakes (see maxChange); get_stock_history shows them. Items whose stock never changed in the range aren't listed. Stock is changed by hand in the shop app (tool picks, receiving, counts, shipping), so a recount that corrects the stock also counts as units in or out.",
      inputSchema: RankStockChangesInput,
      annotations: { readOnlyHint: true },
    },
    async ({ itemType: type, from, to, maxChange, customer, sort, order, limit, offset }) => {
      if (customer && type !== 'part') throw new Error('customer only applies to parts.');
      const { fromDate, toDate } = parseRange(from, to);
      const page = await Audits.rankStockChanges({
        type,
        from: fromDate,
        to: toDate,
        maxChange,
        customerId: customer ? await findCustomerId(customer) : undefined,
        sort,
        order,
        limit,
        offset,
      });
      const described = await describeItems(type, page.items);
      const nextOffset = offset + page.items.length;

      return jsonResult({
        total: page.total,
        nextOffset: nextOffset < page.total ? nextOffset : null,
        totals: page.totals,
        items: page.items.map(({ itemId, snapshot: _snapshot, ...stats }) => ({
          id: itemId,
          ...described.get(itemId),
          ...stats,
        })),
      });
    },
  );

  server.registerTool(
    'get_stock_history',
    {
      title: 'Get stock history',
      description:
        "One part's or cutting tool's stock changes over a time range, oldest first: when, from what to what, and the device it was changed on. A change flagged outlier is taken as a data-entry mistake (see maxChange) and left out of totals. totals covers the whole range, not only this page.",
      inputSchema: GetStockHistoryInput,
      annotations: { readOnlyHint: true },
    },
    async ({ itemType: type, id, from, to, maxChange, limit, offset }) => {
      const { fromDate, toDate } = parseRange(from, to);
      const page = await Audits.getStockChanges({
        type,
        itemId: id,
        from: fromDate,
        to: toDate,
        maxChange,
        limit,
        offset,
      });
      const described = await describeItems(type, [{ itemId: id, snapshot: {} }]);
      const item = described.get(id);
      if (item?.deleted && !page.total) throw new Error(`No ${type} with id ${id}.`);
      const nextOffset = offset + page.items.length;

      return jsonResult({
        id,
        ...item,
        totals: page.totals,
        total: page.total,
        nextOffset: nextOffset < page.total ? nextOffset : null,
        changes: page.items,
      });
    },
  );
}
