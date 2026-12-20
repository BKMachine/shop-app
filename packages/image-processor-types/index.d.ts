// The image processor's request bodies. @types/shop-app includes these, so the main server
// sends exactly what the image processor reads.
declare global {
  interface PrintLocationBody {
    loc: string;
    pos: string;
  }

  interface PrintItemBody {
    description: string;
    identifier: string;
    entity: string;
    loc: string;
    pos: string;
    qrText: string;
    imageUrl?: string;
    labelOffsetX?: number;
    labelOffsetY?: number;
  }

  interface PrintJobTravelerRow {
    label: string;
    value: string;
  }

  interface PrintJobTravelerShipment {
    shipDate: string;
    qty: string;
    po?: string;
    lineId?: string;
  }

  interface PrintJobTravelerRoutingOp {
    /** Display op number, e.g. "OP10". */
    op: string;
    operation: string;
    department: string;
  }

  interface PrintJobTravelerBody {
    jobNumber: number;
    barcodeText: string;
    partImageUrl?: string;
    jobDetails: PrintJobTravelerRow[];
    partDetails: PrintJobTravelerRow[];
    shipmentPlan?: PrintJobTravelerShipment[];
    routing?: PrintJobTravelerRoutingOp[];
    operatorNotes?: string;
  }
}

export {};
