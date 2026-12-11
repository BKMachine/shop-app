import { PlacementKey, PlacementRequest } from '../presence_placements.js';

describe('presence placements', () => {
  it('accept node and radar keys only', () => {
    expect(PlacementKey.safeParse('node:dave_s_office').success).toBe(true);
    expect(PlacementKey.safeParse('radar:presence-fa3628').success).toBe(true);
    expect(PlacementKey.safeParse('dave_s_office').success).toBe(false);
    expect(PlacementKey.safeParse('node:').success).toBe(false);
    expect(PlacementKey.safeParse('node:a/b').success).toBe(false);
    expect(PlacementKey.safeParse('node:$where').success).toBe(false);
  });

  it('accept a position near the building and nothing else', () => {
    expect(PlacementRequest.safeParse({ x: 53.6, y: 21.1 }).success).toBe(true);
    expect(PlacementRequest.safeParse({ x: -10, y: 105 }).success).toBe(true);
    expect(PlacementRequest.safeParse({ x: 9000, y: 0 }).success).toBe(false);
    expect(PlacementRequest.safeParse({ x: '53', y: 21 }).success).toBe(false);
    expect(PlacementRequest.safeParse({ x: 1, y: 2, key: 'node:other' }).success).toBe(false);
  });
});
