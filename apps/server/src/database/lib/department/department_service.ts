import Department, { type DepartmentDoc } from './department_model.js';

// The colours the Reports chart used before departments carried their own. No red or green: those
// mean alarm/overdue and running/on track elsewhere in the app.
const SEED_COLORS: Record<string, string> = {
  '3 axis': '#257de0',
  dts: '#f47230',
  lathe: '#6a4ce2',
  robodrill: '#f2a600',
  swiss: '#ee7fac',
};
// A department without a seed colour gets one of these, chosen from its name.
const SPARE_COLORS = ['#8c6d46', '#4f6d7a', '#0097b2', '#a0479b'];

/** The starting colour for a department: its seed colour, or a spare one picked by name. */
export function defaultDepartmentColor(name: string): string {
  const key = name.trim().toLowerCase();
  const seeded = SEED_COLORS[key];
  if (seeded) return seeded;
  let hash = 0;
  for (const char of key) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return SPARE_COLORS[hash % SPARE_COLORS.length] ?? '#4f6d7a';
}

async function list(): Promise<DepartmentDoc[]> {
  return Department.find({}).sort({ name: 1 });
}

async function getNameById(): Promise<Map<string, string>> {
  const departments = await Department.find({}, { name: 1 }).lean();
  return new Map(departments.map((department) => [department._id.toString(), department.name]));
}

async function create(data: DepartmentCreate): Promise<DepartmentDoc> {
  const name = data.name.trim();
  const department = new Department({ name, color: data.color || defaultDepartmentColor(name) });
  await department.save();
  return department;
}

async function update(data: DepartmentUpdate): Promise<DepartmentDoc> {
  const updatedDepartment = await Department.findByIdAndUpdate(
    data._id,
    { name: data.name.trim(), ...(data.color ? { color: data.color } : {}) },
    { returnDocument: 'after' },
  );

  if (!updatedDepartment) {
    throw new Error(`Unable to update department document id: ${data._id}`);
  }

  return updatedDepartment;
}

/** Gives every department without a colour its starting one. Returns how many were set. */
async function seedColors(): Promise<number> {
  const departments = await Department.find(
    { $or: [{ color: { $exists: false } }, { color: '' }, { color: null }] },
    { name: 1 },
  ).lean();
  if (!departments.length) return 0;
  await Department.bulkWrite(
    departments.map((department) => ({
      updateOne: {
        filter: { _id: department._id },
        update: { $set: { color: defaultDepartmentColor(department.name) } },
      },
    })),
  );
  return departments.length;
}

export default {
  list,
  getNameById,
  create,
  update,
  seedColors,
};
