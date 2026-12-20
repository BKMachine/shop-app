import { summarizeToolUse } from '../tool_use_summary.js';

function row(fields: Partial<ToolUseRow> & Pick<ToolUseRow, 'day' | 'id'>): ToolUseRow {
  return {
    item: fields.id.toUpperCase(),
    description: `Tool ${fields.id}`,
    category: 'milling',
    toolType: 'End Mill',
    unitsOut: 0,
    unitsIn: 0,
    costOut: 0,
    costIn: 0,
    ...fields,
  };
}

// 2026-12-14 is a Monday; 2026-12-21 the Monday after.
const rows: ToolUseRow[] = [
  row({ day: '2026-12-14', id: 'a', unitsOut: 2, costOut: 40.5 }),
  row({ day: '2026-12-15', id: 'a', unitsOut: 1, costOut: 20.25, unitsIn: 10, costIn: 202.5 }),
  row({ day: '2026-12-15', id: 'b', toolType: 'Drill', unitsOut: 5, costOut: 15 }),
  row({
    day: '2026-12-21',
    id: 'c',
    category: 'turning',
    toolType: 'Insert',
    unitsOut: 10,
    costOut: 80,
  }),
];

describe('summarizeToolUse', () => {
  it('totals the whole range', () => {
    expect(summarizeToolUse(rows, 'tool', 'costOut').totals).toEqual({
      unitsOut: 18,
      unitsIn: 10,
      costOut: 155.75,
      costIn: 202.5,
      tools: 3,
    });
  });

  it('ranks tools by cost or by units taken, with the days each was taken', () => {
    const items = (sort: 'costOut' | 'unitsOut') =>
      summarizeToolUse(rows, 'tool', sort).rows.map((item) => ('item' in item ? item.item : null));
    expect(items('costOut')).toEqual(['C', 'A', 'B']);
    expect(items('unitsOut')).toEqual(['C', 'B', 'A']);
    expect(summarizeToolUse(rows, 'tool', 'costOut').rows[1]).toMatchObject({
      id: 'a',
      unitsOut: 3,
      costOut: 60.75,
      daysUsed: 2,
    });
  });

  it('groups by tool type and category', () => {
    expect(summarizeToolUse(rows, 'toolType', 'costOut').rows).toEqual([
      { toolType: 'Insert', tools: 1, unitsOut: 10, unitsIn: 0, costOut: 80, costIn: 0 },
      { toolType: 'End Mill', tools: 1, unitsOut: 3, unitsIn: 10, costOut: 60.75, costIn: 202.5 },
      { toolType: 'Drill', tools: 1, unitsOut: 5, unitsIn: 0, costOut: 15, costIn: 0 },
    ]);
    expect(summarizeToolUse(rows, 'category', 'costOut').rows).toEqual([
      expect.objectContaining({ category: 'turning', tools: 1, costOut: 80 }),
      expect.objectContaining({ category: 'milling', tools: 2, costOut: 75.75 }),
    ]);
  });

  it('lists weeks from Monday and months, oldest first', () => {
    expect(summarizeToolUse(rows, 'week', 'costOut').rows).toEqual([
      expect.objectContaining({ weekOf: '2026-12-14', tools: 2, unitsOut: 8 }),
      expect.objectContaining({ weekOf: '2026-12-21', tools: 1, unitsOut: 10 }),
    ]);
    expect(summarizeToolUse(rows, 'month', 'costOut').rows).toEqual([
      expect.objectContaining({ month: '2026-12', tools: 3, unitsOut: 18 }),
    ]);
  });
});
