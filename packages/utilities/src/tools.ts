interface OrderQtyInput {
  autoReorder?: boolean | null;
  stock?: number | null;
  reorderThreshold?: number | null;
  reorderQty?: number | null;
  manualOrderQty?: number | null;
}

/** The auto reorder qty, which only counts once the stock is at or below the threshold. */
export function getAutoOrderQty(tool: OrderQtyInput): number {
  const triggered =
    Boolean(tool.autoReorder) && Number(tool.stock) <= Number(tool.reorderThreshold);
  return triggered ? Number(tool.reorderQty) || 0 : 0;
}

/** What to order: the larger of the triggered auto reorder qty and the manual order qty. */
export function getOrderQty(tool: OrderQtyInput): number {
  return Math.max(getAutoOrderQty(tool), Number(tool.manualOrderQty) || 0);
}

/** Whether the manual order qty is what sets the order. */
export function isManualOrderQty(tool: OrderQtyInput): boolean {
  return (Number(tool.manualOrderQty) || 0) > getAutoOrderQty(tool);
}
