import assert from 'node:assert/strict';
import test from 'node:test';
import { getAutoOrderQty, getOrderQty, isManualOrderQty } from './tools.js';

const tool = {
  autoReorder: true,
  stock: 2,
  reorderThreshold: 3,
  reorderQty: 10,
  manualOrderQty: 0,
};

test('the auto reorder qty counts only once stock is at or below the threshold', () => {
  assert.equal(getAutoOrderQty(tool), 10);
  assert.equal(getAutoOrderQty({ ...tool, stock: 3 }), 10);
  assert.equal(getAutoOrderQty({ ...tool, stock: 4 }), 0);
  assert.equal(getAutoOrderQty({ ...tool, autoReorder: false }), 0);
});

test('the order is the larger of the auto and manual qty', () => {
  assert.equal(getOrderQty(tool), 10);
  assert.equal(getOrderQty({ ...tool, manualOrderQty: 12 }), 12);
  assert.equal(getOrderQty({ ...tool, stock: 9, manualOrderQty: 4 }), 4);
  assert.equal(isManualOrderQty({ ...tool, manualOrderQty: 12 }), true);
  assert.equal(isManualOrderQty({ ...tool, manualOrderQty: 5 }), false);
});
