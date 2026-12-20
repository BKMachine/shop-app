interface PlannedShipmentInput {
  qty: number;
  po?: string | null;
  lineId?: string | null;
}

interface RecordedShipmentInput {
  qty: number;
  po?: string | null;
  lineId?: string | null;
}

export interface ShipmentAllocation {
  /** Parts shipped against each planned row, in plan order. */
  shippedQtys: number[];
  /** For each recorded shipment, the planned rows (indexes, in order) it filled. */
  recordRows: number[][];
}

/**
 * How recorded shipments fill a job's shipment plan. A shipment with a line ID fills the planned
 * rows with the same line ID first (and the same PO, when both have one); what is left of it, and
 * every shipment without a line ID, fills rows in plan order. A row never takes more than its qty.
 */
export function allocateShipments(
  schedule: readonly PlannedShipmentInput[],
  records: readonly RecordedShipmentInput[],
): ShipmentAllocation {
  const shippedQtys = schedule.map(() => 0);
  const recordRows = records.map(() => new Set<number>());

  const fill = (recordIndex: number, qty: number, rowFits: (index: number) => boolean) => {
    let left = qty;
    schedule.forEach((entry, index) => {
      if (left < 1 || !rowFits(index)) return;
      const fillQty = Math.min(left, entry.qty - (shippedQtys[index] ?? 0));
      if (fillQty < 1) return;
      shippedQtys[index] = (shippedQtys[index] ?? 0) + fillQty;
      recordRows[recordIndex]?.add(index);
      left -= fillQty;
    });
    return left;
  };

  const leftoverQtys = records.map((record, recordIndex) => {
    const lineId = record.lineId?.trim() ?? '';
    const po = record.po?.trim() ?? '';
    if (!lineId) return record.qty;
    return fill(recordIndex, record.qty, (index) => {
      const entry = schedule[index];
      if (entry?.lineId?.trim() !== lineId) return false;
      const entryPo = entry.po?.trim() ?? '';
      return !po || !entryPo || po === entryPo;
    });
  });

  leftoverQtys.forEach((qty, recordIndex) => {
    fill(recordIndex, qty, () => true);
  });

  return {
    shippedQtys,
    recordRows: recordRows.map((rows) => [...rows].sort((left, right) => left - right)),
  };
}
