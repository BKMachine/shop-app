import type { HydratedDocument } from 'mongoose';

declare global {
  interface ToolFields {
    description: string;
    item?: string;
    barcode?: string;
    barcodes?: string[];
    stock: number;
    stockLastUpdatedAt?: string | null;
    img?: string;
    category: ToolCategory;
    toolType?: string;
    coating?: string;
    flutes?: number;
    autoReorder: boolean;
    reorderQty: number;
    reorderThreshold: number;
    manualOrderQty?: number;
    productLink?: string;
    techDataLink?: string;
    orderLink?: string;
    cost: number;
    onOrder: boolean;
    orderedOn?: string;
    location?: string | null;
    position?: string;
    cuttingDia?: number;
    fluteLength?: number;
    isoMaterials?: number;
  }

  interface Tool extends ToolFields {
    _id: string;
    vendor?: Vendor;
    supplier?: Supplier;
  }

  interface ToolCreate extends ToolFields {
    vendor?: string;
    supplier?: string;
  }

  interface ToolUpdate extends ToolCreate {
    _id: string;
    __v?: number;
  }

  interface ToolListItem extends Tool {
    vendor?: Vendor;
    supplier?: Supplier;
  }

  interface ToolReorder extends Tool {
    _id: Types.ObjectId;
    item: string;
    vendor: Vendor;
    supplier: Supplier;
  }

  type ToolCategory = 'milling' | 'turning' | 'swiss' | 'other';
  type ToolFilterCategory = ToolCategory | 'all';

  /** One tool's stock taken out and put back on one shop day, at the tool's cost then. */
  interface ToolUseRow {
    /** The shop day, YYYY-MM-DD. */
    day: string;
    id: string;
    item: string;
    description: string;
    category: string;
    toolType: string;
    unitsOut: number;
    unitsIn: number;
    /** Dollars: the units out at the cost the tool had when each was taken. */
    costOut: number;
    costIn: number;
  }

  interface ToolCategoryGroups {
    milling: string[];
    turning: string[];
    swiss: string[];
    other: string[];
  }

  interface ToolListFilters {
    category?: ToolFilterCategory;
    search?: string;
    toolType?: string;
    isoMaterial?: string;
    hiddenToolTypes?: string[];
    location?: string;
    position?: string;
    cuttingDia?: string;
    minFluteLength?: string;
    /** Only tools whose stock is at or below their reorder threshold. */
    lowStock?: boolean;
    sort?: string;
    order?: 'asc' | 'desc';
    limit?: number;
    offset?: number;
  }

  type ToolListResult = PaginatedResult<Tool>;

  interface ToolListDocs extends Omit<ToolListResult, 'items'> {
    items: HydratedDocument<ToolFields>[];
  }

  type ToolListResponse = ToolListResult;

  interface ToolCategorySettings {
    _id: 'tool-categories';
    groups: ToolCategoryGroups;
  }

  type ToolCategoryTypeCounts = Record<ToolCategory, Record<string, number>>;

  interface ToolCategorySettingsResponse extends ToolCategorySettings {
    counts: ToolCategoryTypeCounts;
  }
}
