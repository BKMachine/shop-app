import { computed, ref } from 'vue';
import { fetchDepartments } from '@/lib/machineDepartments';
import api from '@/plugins/axios';

/**
 * The app-wide department filter, set from the app bar and kept on this device. Home, Schedule,
 * Status and the Review warnings show only the departments it includes; Parts and Reports can
 * narrow to them too.
 *
 * It keeps the departments left out, by `_id`, so a renamed department stays as it was and a new
 * one shows until someone leaves it out.
 */
const STORAGE_KEY = 'shop-app-hidden-departments';
/** The pages' own filters before this one, by department name; the first found seeds it once. */
const LEGACY_STORAGE_KEYS = [
  'home-included-departments',
  'schedule-included-departments',
  'status-included-departments',
];

/** Every department, by name. */
export const departments = ref<Department[]>([]);
export const departmentsLoaded = ref(false);
const hiddenIds = ref<string[]>(readStringList(STORAGE_KEY) ?? []);

const hiddenSet = computed(() => new Set(hiddenIds.value));

/** Whether the filter leaves any department out. */
export const hasDepartmentFilter = computed(() =>
  departments.value.some((department) => hiddenSet.value.has(department._id)),
);

/** The departments the filter includes, by name. */
export const shownDepartments = computed(() =>
  departments.value.filter((department) => !hiddenSet.value.has(department._id)),
);

/** What the filter shows, for a button or a note: "All departments", one name, or a count. */
export const departmentFilterLabel = computed(() => {
  if (!hasDepartmentFilter.value) return 'All departments';
  const shown = shownDepartments.value;
  if (!shown.length) return 'No departments';
  if (shown.length === 1) return shown[0]?.name ?? '';
  return `${shown.length} departments`;
});

/**
 * Whether something in the department with this `_id` shows. With the filter off everything does;
 * with it on, only what is in an included department, so machines with none are left out.
 */
export function isDepartmentShown(id: string | null | undefined): boolean {
  if (!hasDepartmentFilter.value) return true;
  return Boolean(id) && shownDepartments.value.some((department) => department._id === id);
}

/** As isDepartmentShown, for records that name their department rather than give its `_id`. */
export function isDepartmentNameShown(name: string | null | undefined): boolean {
  if (!hasDepartmentFilter.value) return true;
  const trimmed = name?.trim();
  return (
    Boolean(trimmed) && shownDepartments.value.some((department) => department.name === trimmed)
  );
}

export function setDepartmentShown(id: string, shown: boolean): void {
  const next = new Set(hiddenIds.value);
  if (shown) next.delete(id);
  else next.add(id);
  saveHidden([...next]);
}

export function setAllDepartmentsShown(shown: boolean): void {
  saveHidden(shown ? [] : departments.value.map((department) => department._id));
}

/** The machine types in each department, by its `_id`, e.g. Robodrill → mill. */
const machineTypesByDepartment = ref(new Map<string, Set<MachineType>>());

/**
 * The departments whose parts the shown departments' machines can run: the shown ones and any
 * sharing a machine type with them, so 3 Axis brings in the Robodrill and DT parts, all being
 * mills. The Schedule fits ops to machines the same way.
 */
export const partDepartmentIds = computed(() => {
  const shown = shownDepartments.value.map((department) => department._id);
  const types = new Set(shown.flatMap((id) => [...(machineTypesByDepartment.value.get(id) ?? [])]));
  const related = [...machineTypesByDepartment.value]
    .filter(([, departmentTypes]) => [...departmentTypes].some((type) => types.has(type)))
    .map(([id]) => id);
  return [...new Set([...shown, ...related])];
});

let loadingMachineTypes: Promise<void> | null = null;

/** Loads which machine types each department has, once, for partDepartmentIds. */
export function loadDepartmentMachineTypes(): Promise<void> {
  loadingMachineTypes ??= (async () => {
    try {
      const { data } = await api.get<MachineConfig[]>('/machines');
      const types = new Map<string, Set<MachineType>>();
      for (const machine of data) {
        if (!machine.departmentId) continue;
        const set = types.get(machine.departmentId) ?? new Set<MachineType>();
        set.add(machine.type);
        types.set(machine.departmentId, set);
      }
      machineTypesByDepartment.value = types;
    } catch (error) {
      loadingMachineTypes = null;
      console.warn('Unable to load the machine types by department.', error);
    }
  })();
  return loadingMachineTypes;
}

let loading: Promise<void> | null = null;

/** Loads the departments, once; again with `force`, after Settings changes them. */
export function loadDepartments(force = false): Promise<void> {
  if (loading && !force) return loading;
  loading = (async () => {
    try {
      departments.value = await fetchDepartments();
      seedFromLegacy();
    } catch (error) {
      console.warn('Unable to load the departments.', error);
    } finally {
      departmentsLoaded.value = true;
    }
  })();
  return loading;
}

/**
 * The first time on a device, starts from the filter Home, Schedule or Status had, which kept the
 * departments included by name.
 */
function seedFromLegacy(): void {
  if (typeof window === 'undefined' || window.localStorage.getItem(STORAGE_KEY) !== null) return;
  if (!departments.value.length) return;
  const names = LEGACY_STORAGE_KEYS.map(readStringList).find((list) => list?.length);
  const included = new Set(names ?? []);
  saveHidden(
    names
      ? departments.value
          .filter((department) => !included.has(department.name))
          .map((department) => department._id)
      : [],
  );
  for (const key of LEGACY_STORAGE_KEYS) window.localStorage.removeItem(key);
}

function saveHidden(ids: string[]): void {
  hiddenIds.value = ids;
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
}

function readStringList(key: string): string[] | null {
  if (typeof window === 'undefined') return null;
  const stored = window.localStorage.getItem(key);
  if (stored === null) return null;
  try {
    const parsed: unknown = JSON.parse(stored);
    return Array.isArray(parsed)
      ? parsed.filter((value): value is string => typeof value === 'string')
      : [];
  } catch {
    return [];
  }
}
