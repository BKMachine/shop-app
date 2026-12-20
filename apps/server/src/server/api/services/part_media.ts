import { getEntityId, normalizeIdArray, toPlainEntity } from '../../../utilities/entities.js';

/** A part as PartService.update takes it, with its image and document ids as plain strings. */
export type PartMediaUpdate = Omit<Part, 'customer' | 'material' | 'imageIds' | 'documentIds'> & {
  customer: string;
  material?: string | null;
  imageIds?: string[];
  documentIds?: string[];
};

/** A loaded part turned back into an update, so its gallery or documents can be changed. */
export function toPartMediaUpdate(part: unknown): PartMediaUpdate {
  const plainPart = toPlainEntity(part);

  return {
    ...(plainPart as unknown as Part),
    _id: String(plainPart._id ?? ''),
    customer: getEntityId(plainPart.customer) ?? '',
    material: getEntityId(plainPart.material) ?? null,
    imageIds: normalizeIdArray(plainPart.imageIds),
    documentIds: normalizeIdArray(plainPart.documentIds),
  };
}
