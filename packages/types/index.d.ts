/// <reference path="./src/api.d.ts" />
/// <reference path="./src/elastic.d.ts" />
/// <reference path="./src/express.d.ts" />
/// <reference path="./src/machine.d.ts" />
/// <reference path="./src/materials.d.ts" />
/// <reference path="./src/mtconnect.d.ts" />
/// <reference path="./src/parts.d.ts" />
/// <reference path="./src/pdf_parser.d.ts" />
/// <reference path="./src/presence.d.ts" />
/// <reference path="./src/reviews.d.ts" />
/// <reference path="./src/socket.io.d.ts" />
/// <reference path="./src/tooling.d.ts" />

declare global {
  type Rule = (value: string) => boolean | string;
  type Rules<Key extends string = string> = Record<Key, Rule>;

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

  interface LabelOffset {
    x: number;
    y: number;
  }

  interface MiscSettings {
    _id: 'misc-settings';
    itemLabelOffset: LabelOffset;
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

  interface PrintRequest {
    printerName: string;
    labelXml: string;
  }

  interface RecentImage {
    id: string;
    url: string;
    createdAt: string;
  }

  interface MyImageData {
    id: string;
    url: string;
    createdAt: string;
    isMain?: boolean;
  }

  interface MyDocumentData {
    id: string;
    filename: string;
    originalName: string;
    url: string;
    mimeType?: string;
    extension?: string;
    size: number;
    createdAt: string;
  }

  interface MyPartNoteData {
    _id: string;
    text: string;
    priority: 'critical' | 'default';
    createdAt: string;
    updatedAt: string;
    createdByDeviceId: string;
    createdByDisplayName: string;
    updatedByDeviceId: string;
    updatedByDisplayName: string;
  }
}

export {};
