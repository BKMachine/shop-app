import assert from 'node:assert/strict';
import test from 'node:test';
import { allocateShipments } from './jobs.js';

test('shipments without line IDs fill the plan in order', () => {
  const result = allocateShipments(
    [{ qty: 100 }, { qty: 100 }, { qty: 100 }],
    [{ qty: 150 }, { qty: 30 }],
  );
  assert.deepEqual(result.shippedQtys, [100, 80, 0]);
  assert.deepEqual(result.recordRows, [[0, 1], [1]]);
});

test('a shipment with a line ID fills its own row first, out of plan order', () => {
  const result = allocateShipments(
    [
      { qty: 50, lineId: '1' },
      { qty: 50, lineId: '2' },
      { qty: 50, lineId: '3' },
    ],
    [{ qty: 50, lineId: '3' }],
  );
  assert.deepEqual(result.shippedQtys, [0, 0, 50]);
  assert.deepEqual(result.recordRows, [[2]]);
});

test('what a line ID row cannot hold spills into the plan in order', () => {
  const result = allocateShipments(
    [
      { qty: 50, lineId: '1' },
      { qty: 50, lineId: '2' },
    ],
    [{ qty: 70, lineId: '2' }],
  );
  assert.deepEqual(result.shippedQtys, [20, 50]);
  assert.deepEqual(result.recordRows, [[0, 1]]);
});

test('a line ID only matches a row whose PO agrees, when both have one', () => {
  const result = allocateShipments(
    [
      { qty: 10, po: 'A', lineId: '1' },
      { qty: 10, po: 'B', lineId: '1' },
    ],
    [
      { qty: 10, po: 'B', lineId: ' 1 ' },
      { qty: 5, lineId: '1' },
    ],
  );
  assert.deepEqual(result.shippedQtys, [5, 10]);
  assert.deepEqual(result.recordRows, [[1], [0]]);
});

test('shipping more than the plan leaves the rows full', () => {
  const result = allocateShipments([{ qty: 10 }], [{ qty: 25 }]);
  assert.deepEqual(result.shippedQtys, [10]);
  assert.deepEqual(result.recordRows, [[0]]);
});
