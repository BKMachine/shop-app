import { DateTime } from 'luxon';

// Tool use rows (one tool on one day), totaled for get_tool_use. Kept apart from the tool so it
// can be tested without a database.

type ToolUseGroup = 'tool' | 'toolType' | 'category' | 'day' | 'week' | 'month';

/** The field each group other than a tool is named by. */
const GROUP_LABELS = {
  toolType: 'toolType',
  category: 'category',
  day: 'day',
  week: 'weekOf',
  month: 'month',
} as const;

interface ToolUseTally {
  unitsOut: number;
  unitsIn: number;
  costOut: number;
  costIn: number;
}

const cents = (dollars: number) => Math.round(dollars * 100) / 100;

function roundUse({ unitsOut, unitsIn, costOut, costIn }: ToolUseTally): ToolUseTally {
  return { unitsOut, unitsIn, costOut: cents(costOut), costIn: cents(costIn) };
}

/** The tool use rows (one tool on one day) totaled by what `groupBy` names. */
export function summarizeToolUse(
  rows: readonly ToolUseRow[],
  groupBy: ToolUseGroup,
  sort: 'costOut' | 'unitsOut',
) {
  const totals = { unitsOut: 0, unitsIn: 0, costOut: 0, costIn: 0 };
  for (const row of rows) {
    totals.unitsOut += row.unitsOut;
    totals.unitsIn += row.unitsIn;
    totals.costOut += row.costOut;
    totals.costIn += row.costIn;
  }

  const keyOf = (row: ToolUseRow): string => {
    switch (groupBy) {
      case 'tool':
        return row.id;
      case 'toolType':
        return row.toolType || '';
      case 'category':
        return row.category;
      case 'day':
        return row.day;
      case 'week':
        return DateTime.fromISO(row.day).startOf('week').toISODate() ?? row.day;
      case 'month':
        return row.day.slice(0, 7);
    }
  };

  const groups = new Map<
    string,
    ToolUseTally & { first: ToolUseRow; tools: Set<string>; days: Set<string> }
  >();
  for (const row of rows) {
    const key = keyOf(row);
    let group = groups.get(key);
    if (!group) {
      group = {
        unitsOut: 0,
        unitsIn: 0,
        costOut: 0,
        costIn: 0,
        first: row,
        tools: new Set(),
        days: new Set(),
      };
      groups.set(key, group);
    }
    group.unitsOut += row.unitsOut;
    group.unitsIn += row.unitsIn;
    group.costOut += row.costOut;
    group.costIn += row.costIn;
    group.tools.add(row.id);
    if (row.unitsOut > 0) group.days.add(row.day);
  }

  const chronological = groupBy === 'day' || groupBy === 'week' || groupBy === 'month';
  const entries = [...groups.entries()].sort(([leftKey, left], [rightKey, right]) =>
    chronological
      ? leftKey.localeCompare(rightKey)
      : right[sort] - left[sort] ||
        right.unitsOut - left.unitsOut ||
        leftKey.localeCompare(rightKey),
  );

  const groupRows = entries.map(([key, { first, tools, days, ...tally }]) => {
    const use = roundUse(tally);
    if (groupBy === 'tool') {
      return {
        id: first.id,
        item: first.item || null,
        description: first.description,
        category: first.category,
        toolType: first.toolType || null,
        ...use,
        daysUsed: days.size,
      };
    }
    return { [GROUP_LABELS[groupBy]]: key || null, tools: tools.size, ...use };
  });

  return {
    totals: { ...roundUse(totals), tools: new Set(rows.map((row) => row.id)).size },
    rows: groupRows,
  };
}
