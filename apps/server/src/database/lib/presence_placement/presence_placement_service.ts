import PresencePlacementModel from './presence_placement_model.js';

async function list(): Promise<PresencePlacement[]> {
  return PresencePlacementModel.find({}, { _id: 0, key: 1, x: 1, y: 1 })
    .sort({ key: 1 })
    .lean<PresencePlacement[]>();
}

async function set(key: string, x: number, y: number): Promise<PresencePlacement> {
  const placement = { key, x: round(x), y: round(y) };
  await PresencePlacementModel.updateOne({ key }, placement, { upsert: true });
  return placement;
}

/** False if there was nothing placed under that key. */
async function remove(key: string): Promise<boolean> {
  const { deletedCount } = await PresencePlacementModel.deleteOne({ key });
  return deletedCount > 0;
}

/** A tenth of a foot is closer than anyone places a sensor by dragging it. */
const round = (value: number) => Math.round(value * 10) / 10;

export default { list, set, remove };
