<template>
  <div class="container">
    <header v-if="isAdmin" class="status-header">
      <span class="status-header__label">Accruing</span>
      <strong class="status-header__value">{{ formatHourlyRate(accruingHourlyRate) }}/hr</strong>
      <span v-if="incompleteGreenMachineCount" class="status-header__incomplete">
        Missing data: {{ incompleteGreenMachineCount }}
      </span>
    </header>
    <draggable
      v-model="visibleTiles"
      class="inner-container"
      drag-class="machine--dragging"
      ghost-class="machine--ghost"
      item-key="id"
      @change="persistMachineOrder"
    >
      <template #item="{ element }">
        <div
          :class="[
            'machine',
            {
              'machine--blank': isBlankTile(element),
              'machine--blank-revealed': isBlankTile(element) && revealedBlankTileId === element.id,
            },
          ]"
          @pointercancel="handleBlankPressCancel()"
          @pointerdown="isBlankTile(element) ? handleBlankPressStart(element.id) : undefined"
          @pointerleave="handleBlankPressCancel()"
          @pointerup="handleBlankPressCancel()"
        >
          <MachineTile
            v-if="!isBlankTile(element)"
            :data="element"
            :show-offline-cycle-times="showOfflineCycleTimes"
          />
          <div v-else class="blank-tile">
            <button
              aria-label="Delete blank tile"
              class="blank-tile__delete"
              type="button"
              @click.stop="removeBlankTile(element.id)"
            >
              Delete
            </button>
          </div>
        </div>
      </template>
    </draggable>

    <!-- Its own row under the tiles, so the boxes and the cog never cover a tile. -->
    <footer class="status-footer">
      <div v-if="displayDepartmentPerformance.length" class="department-performance" role="status">
        <div
          v-for="entry in displayDepartmentPerformance"
          :key="entry.department"
          :class="[
            'department-performance__item',
            { 'department-performance__item--total': isTotalDepartmentPerformance(entry) },
          ]"
        >
          <div
            :class="[
              'department-performance__box',
              `department-performance__box--${getDepartmentPerformanceTone(entry.greenPercent)}`,
            ]"
            :title="`${entry.department}: ${formatDepartmentPercent(entry.greenPercent)}`"
          >
            <div class="department-performance__label">{{ entry.department }}</div>
            <div class="department-performance__value-row">
              <span aria-hidden="true" class="department-performance__dot" />
              <div class="department-performance__value">
                {{ formatDepartmentPercent(entry.greenPercent) }}
              </div>
              <div class="department-performance__trend" :class="trendClass(entry.trend)">
                <span class="department-performance__trend-glyph">
                  {{ entry.trend === 'up' ? '▲' : entry.trend === 'down' ? '▼' : '•' }}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
      <v-menu location="top end">
        <template #activator="{ props }">
          <v-badge
            class="settings-button"
            color="error"
            dot
            location="top end"
            :model-value="hasMachineMissingDepartment"
            offset-x="2"
            offset-y="2"
            size="small"
          >
            <v-btn v-bind="props" color="surface" elevation="8" icon="mdi-cog-outline" />
          </v-badge>
        </template>

        <v-list density="comfortable" min-width="220">
          <v-menu location="start center">
            <template #activator="{ props }">
              <v-list-item
                v-bind="props"
                append-icon="mdi-menu-left"
                prepend-icon="mdi-help-circle-outline"
                title="What the colors mean"
              />
            </template>

            <StatusLegend />
          </v-menu>
          <v-menu :close-on-content-click="false" location="start center">
            <template #activator="{ props }">
              <v-list-item
                v-bind="props"
                append-icon="mdi-menu-left"
                prepend-icon="mdi-domain-switch"
                title="Departments"
              />
            </template>

            <v-list density="compact" min-width="260">
              <v-list-subheader>Included Departments</v-list-subheader>
              <v-list-item v-if="departmentOptions.length" density="compact">
                <template #prepend>
                  <v-checkbox-btn
                    :indeterminate="hasDepartmentFilter"
                    :model-value="areAllDepartmentsIncluded"
                    @update:model-value="toggleAllDepartments($event)"
                  />
                </template>
                <v-list-item-title>All Departments</v-list-item-title>
              </v-list-item>
              <v-list-item
                v-for="department in departmentOptions"
                :key="department"
                density="compact"
              >
                <template #prepend>
                  <v-checkbox-btn
                    :model-value="includedDepartmentKeys.includes(department)"
                    @update:model-value="toggleDepartment(department, $event)"
                  />
                </template>
                <v-list-item-title>{{ department }}</v-list-item-title>
              </v-list-item>
              <v-list-item v-if="!departmentOptions.length" density="compact">
                <v-list-item-title>No departments available</v-list-item-title>
              </v-list-item>
            </v-list>
          </v-menu>
          <v-list-item
            :prepend-icon="showOfflineCycleTimes ? 'mdi-timer-off-outline' : 'mdi-timer-outline'"
            :title="showOfflineCycleTimes ? 'Hide Offline Cycle Times' : 'Show Offline Cycle Times'"
            @click="showOfflineCycleTimes = !showOfflineCycleTimes"
          />
          <v-list-item
            prepend-icon="mdi-plus-box-outline"
            title="Add Blank Tile"
            @click="addBlankTile"
          />
          <v-list-item
            prepend-icon="mdi-refresh"
            title="Reset Order"
            @click="openResetOrderConfirm"
          />
          <v-list-item prepend-icon="mdi-cog-outline" title="Machines" @click="openSettings" />
        </v-list>
      </v-menu>
    </footer>
    <ConfirmDialog
      v-model="resetOrderConfirmVisible"
      confirm-text="Reset Order"
      message="Reset the machine tile order back to the default alphabetical layout?"
      title="Reset Machine Order"
      @confirm="resetMachineOrder"
    />
  </div>
</template>

<script setup lang="ts">
import { io } from 'socket.io-client';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import draggable from 'vuedraggable';
import ConfirmDialog from '@/components/ConfirmDialog.vue';
import MachineTile from '@/components/MachineTile.vue';
import StatusLegend from '@/components/status/StatusLegend.vue';
import { fetchMachineDepartmentOptions } from '@/lib/machineDepartments';
import { spindleTone } from '@/lib/spindle_tone';
import api, { statusApi } from '@/plugins/axios';
import { socket as appSocket } from '@/plugins/socket';
import { isAdmin } from '@/state/device';

const MACHINE_ORDER_STORAGE_KEY = 'status-machine-order';
const INCLUDED_DEPARTMENTS_STORAGE_KEY = 'status-included-departments';
const BLANK_TILE_PREFIX = 'blank:';
const DEPARTMENT_PERFORMANCE_INTERVAL_MS = 1000 * 60 * 5; // 5 minutes

type StatusTile = MachineInfo | BlankMachineTile;
type MachineDashboardMetadata = Pick<
  MachineJobDashboardRow,
  | 'jobId'
  | 'jobNumber'
  | 'partId'
  | 'partNumber'
  | 'partDescription'
  | 'partHasIncompleteData'
  | 'partHourlyRate'
  | 'partSummary'
  | 'scheduleMismatch'
  | 'scheduledJobNumber'
> & { jobs: MachineJobSummary[] };

interface DepartmentPerformanceEntry {
  department: string;
  greenPercent: number;
  trend: DepartmentPerformanceTrend;
}

interface DepartmentPerformanceResponse {
  performance: Array<Pick<DepartmentPerformanceEntry, 'department' | 'greenPercent'>>;
}

type DepartmentPerformanceTrend = 'steady' | 'up' | 'down';

const router = useRouter();
const tiles = ref<StatusTile[]>([]);
const resetOrderConfirmVisible = ref(false);
// Session-only: offline tiles hide their last cycle again on reload.
const showOfflineCycleTimes = ref(false);
const includedDepartmentKeys = ref<string[]>(readIncludedDepartments());
const departmentOptions = ref<string[]>([]);
const departmentPerformance = ref<DepartmentPerformanceEntry[]>([]);
const previousDepartmentPerformance = ref<Record<string, number>>({});
const revealedBlankTileId = ref<string | null>(null);
let cachedMachineDashboardMetadata = new Map<string, MachineDashboardMetadata>();
let blankTilePressTimer: ReturnType<typeof setTimeout> | null = null;
let departmentPerformanceTimer: ReturnType<typeof setInterval> | null = null;

const hasDepartmentFilter = computed(() => {
  return (
    departmentOptions.value.length > 0 &&
    includedDepartmentKeys.value.length !== departmentOptions.value.length
  );
});

const areAllDepartmentsIncluded = computed(() => {
  return (
    departmentOptions.value.length > 0 &&
    includedDepartmentKeys.value.length === departmentOptions.value.length
  );
});

const hasMachineMissingDepartment = computed(() => {
  return tiles.value.some((tile) => !isBlankTile(tile) && !tile.departmentId);
});

const accruingHourlyRate = computed(() => {
  const countedPartIds = new Set<string>();

  return tiles.value.reduce((total, tile) => {
    if (isBlankTile(tile) || tile.status !== 'green' || tile.partHasIncompleteData) {
      return total;
    }

    const partId = tile.partId?.trim();
    if (!partId || countedPartIds.has(partId)) {
      return total;
    }

    const hourlyRate = Number(tile.partHourlyRate);
    if (!Number.isFinite(hourlyRate) || hourlyRate <= 0) {
      return total;
    }

    countedPartIds.add(partId);
    return total + hourlyRate;
  }, 0);
});

const incompleteGreenMachineCount = computed(() => {
  return tiles.value.filter(
    (tile) => !isBlankTile(tile) && tile.status === 'green' && tile.partHasIncompleteData,
  ).length;
});

const visibleDepartmentPerformance = computed(() => {
  if (!departmentOptions.value.length || !includedDepartmentKeys.value.length) {
    return departmentPerformance.value;
  }

  const includedDepartments = new Set(includedDepartmentKeys.value);
  return departmentPerformance.value.filter((entry) => includedDepartments.has(entry.department));
});

const displayDepartmentPerformance = computed<DepartmentPerformanceEntry[]>(() => {
  const entries = [...visibleDepartmentPerformance.value];

  if (entries.length <= 1) {
    return entries;
  }

  const totalGreenPercent =
    entries.reduce((sum, entry) => sum + entry.greenPercent, 0) / entries.length;
  const previousVisibleEntries = entries
    .map((entry) => previousDepartmentPerformance.value[entry.department])
    .filter((value): value is number => Number.isFinite(value));
  const previousTotalGreenPercent =
    previousVisibleEntries.length === entries.length
      ? previousVisibleEntries.reduce((sum, value) => sum + value, 0) /
        previousVisibleEntries.length
      : undefined;

  entries.push({
    department: 'Total',
    greenPercent: totalGreenPercent,
    trend: getDepartmentPerformanceTrend(previousTotalGreenPercent, totalGreenPercent),
  });

  return entries;
});

const visibleTiles = computed<StatusTile[]>({
  get() {
    if (!departmentOptions.value.length) return tiles.value;

    const includedDepartments = new Set(includedDepartmentKeys.value);
    return tiles.value.filter((tile) => {
      if (isBlankTile(tile)) return true;

      const department = tile.department?.trim() || '';
      if (department && !departmentOptions.value.includes(department)) return true;
      return Boolean(department) && includedDepartments.has(department);
    });
  },
  set(reorderedVisibleTiles) {
    const visibleIds = new Set(reorderedVisibleTiles.map((tile) => tile.id));
    const nextVisibleTiles = [...reorderedVisibleTiles];

    tiles.value = tiles.value.map((tile) => {
      if (!visibleIds.has(tile.id)) return tile;
      const nextTile = nextVisibleTiles.shift();
      return nextTile ?? tile;
    });
  },
});

const socket = io(import.meta.env.VITE_STATUS_API_URL, {
  transports: ['websocket', 'polling'],
  autoConnect: false,
});

socket.io.on('reconnect', () => {
  console.log('Socket-IO client reconnected.');
  fetchMachines();
});

socket.on('change', (status: { id: string; changes: Changes }) => {
  const { id, changes } = status;
  const index = tiles.value.findIndex((tile) => !isBlankTile(tile) && tile.id === id);
  if (index !== -1 && tiles.value[index] && !isBlankTile(tiles.value[index])) {
    tiles.value[index].state = Object.assign({}, tiles.value[index].state, changes);
  }
});

socket.on('status', (data: { id: string; status: MachineStatus }) => {
  const { id, status } = data;
  const index = tiles.value.findIndex((tile) => !isBlankTile(tile) && tile.id === id);
  if (index !== -1 && tiles.value[index] && !isBlankTile(tiles.value[index])) {
    tiles.value[index].status = status;
  }
});

socket.on('refresh-data', () => {
  fetchMachines();
});

onMounted(async () => {
  await fetchMachines();
  await fetchDepartmentPerformance();
  appSocket.on('job', fetchMachines);
  appSocket.on('jobDeleted', fetchMachines);
  appSocket.on('part', fetchMachines);
  appSocket.on('schedule', fetchMachines);
  departmentPerformanceTimer = setInterval(() => {
    void fetchDepartmentPerformance();
  }, DEPARTMENT_PERFORMANCE_INTERVAL_MS);
  socket.connect();
});

onBeforeUnmount(() => {
  appSocket.off('job', fetchMachines);
  appSocket.off('jobDeleted', fetchMachines);
  appSocket.off('part', fetchMachines);
  appSocket.off('schedule', fetchMachines);
  socket.disconnect();
  clearBlankTilePressTimer();
  if (departmentPerformanceTimer) {
    clearInterval(departmentPerformanceTimer);
    departmentPerformanceTimer = null;
  }
});

async function fetchMachines() {
  Promise.all([
    statusApi.get<MachineInfo[]>('/machines'),
    fetchMachineDashboardMetadata(),
    fetchMachineDepartmentOptions(),
  ])
    .then(([{ data: machines }, machineDashboardMetadata, departments]) => {
      const merged: MachineInfo[] = machines.map((machine) => ({
        ...machine,
        ...machineDashboardMetadata.get(machine.id),
      }));
      tiles.value = orderMachines(merged);
      departmentOptions.value = departments;
      syncIncludedDepartments();
      persistMachineOrder();
    })
    .catch((error) => {
      console.error('Error fetching status:', error);
    });
}

async function fetchMachineDashboardMetadata() {
  try {
    const { data } = await api.get<MachineJobDashboardResponse>('/jobs/machine-dashboard');

    // Rows arrive newest task first per machine; the newest is the primary, all are kept in `jobs`.
    const metadata = new Map<string, MachineDashboardMetadata>();
    for (const machine of data.active) {
      const job: MachineJobSummary = {
        jobId: machine.jobId ?? null,
        jobNumber: machine.jobNumber ?? null,
        op: machine.taskOp ?? null,
        partId: machine.partId ?? null,
        partNumber: machine.partNumber ?? null,
        partSummary: machine.partSummary,
        partHasIncompleteData: machine.partHasIncompleteData ?? false,
      };
      const existing = metadata.get(machine.machineId);
      if (existing) {
        existing.jobs.push(job);
        // Any job on the machine that isn't today's booking flags the tile.
        existing.scheduleMismatch = existing.scheduleMismatch || machine.scheduleMismatch;
        continue;
      }
      metadata.set(machine.machineId, {
        jobId: machine.jobId ?? null,
        jobNumber: machine.jobNumber ?? null,
        jobs: [job],
        partId: machine.partId ?? null,
        partNumber: machine.partNumber ?? null,
        partDescription: machine.partDescription ?? null,
        partHasIncompleteData: machine.partHasIncompleteData ?? false,
        partHourlyRate: machine.partHourlyRate ?? null,
        partSummary: machine.partSummary,
        scheduleMismatch: machine.scheduleMismatch ?? false,
        scheduledJobNumber: machine.scheduledJobNumber ?? null,
      });
    }
    cachedMachineDashboardMetadata = metadata;

    return cachedMachineDashboardMetadata;
  } catch (error) {
    console.warn('Unable to load machine dashboard metadata.', error);
    return cachedMachineDashboardMetadata;
  }
}

async function fetchDepartmentPerformance() {
  try {
    const to = new Date();
    const from = new Date(to.getTime() - 1000 * 60 * 60);
    const { data } = await statusApi.get<DepartmentPerformanceResponse>(
      '/stats/department-performance',
      {
        params: {
          from: from.toISOString(),
          to: to.toISOString(),
        },
      },
    );

    const previousPerformance = new Map(
      departmentPerformance.value.map((entry) => [entry.department, entry.greenPercent]),
    );
    previousDepartmentPerformance.value = Object.fromEntries(previousPerformance);

    departmentPerformance.value = data.performance.map((entry) => ({
      ...entry,
      trend: getDepartmentPerformanceTrend(
        previousPerformance.get(entry.department),
        entry.greenPercent,
      ),
    }));
  } catch (error) {
    console.warn('Unable to load department performance.', error);
  }
}

function orderMachines(data: MachineInfo[]) {
  const orderedIds = getStoredMachineOrder();
  const sortedMachines = [...data].sort((a, b) => a.name.localeCompare(b.name));

  if (!orderedIds.length) {
    return sortedMachines;
  }

  const machineLookup = new Map(sortedMachines.map((machine) => [machine.id, machine]));
  const seenMachineIds = new Set<string>();
  const orderedTiles: StatusTile[] = [];

  for (const id of orderedIds) {
    if (id.startsWith(BLANK_TILE_PREFIX)) {
      orderedTiles.push(createBlankTile(id));
      continue;
    }

    const machine = machineLookup.get(id);
    if (machine) {
      orderedTiles.push(machine);
      seenMachineIds.add(id);
    }
  }

  for (const machine of sortedMachines) {
    if (!seenMachineIds.has(machine.id)) {
      orderedTiles.push(machine);
    }
  }

  return orderedTiles;
}

function getStoredMachineOrder() {
  const storedValue = window.localStorage.getItem(MACHINE_ORDER_STORAGE_KEY);

  if (!storedValue) {
    return [] as string[];
  }

  try {
    const parsedValue = JSON.parse(storedValue);
    return Array.isArray(parsedValue)
      ? parsedValue.filter((value): value is string => typeof value === 'string')
      : [];
  } catch (error) {
    console.warn('Unable to parse stored machine order.', error);
    return [] as string[];
  }
}

function readIncludedDepartments() {
  const storedValue = window.localStorage.getItem(INCLUDED_DEPARTMENTS_STORAGE_KEY);

  if (!storedValue) {
    return [] as string[];
  }

  try {
    const parsedValue = JSON.parse(storedValue);
    return Array.isArray(parsedValue)
      ? parsedValue.filter((value): value is string => typeof value === 'string')
      : [];
  } catch (error) {
    console.warn('Unable to parse stored department filter.', error);
    return [] as string[];
  }
}

function persistMachineOrder() {
  window.localStorage.setItem(
    MACHINE_ORDER_STORAGE_KEY,
    JSON.stringify(tiles.value.map((tile) => tile.id)),
  );
}

function persistIncludedDepartments() {
  window.localStorage.setItem(
    INCLUDED_DEPARTMENTS_STORAGE_KEY,
    JSON.stringify(includedDepartmentKeys.value),
  );
}

function syncIncludedDepartments() {
  if (!departmentOptions.value.length) {
    includedDepartmentKeys.value = [];
    persistIncludedDepartments();
    return;
  }

  const nextIncluded = includedDepartmentKeys.value.filter((department) =>
    departmentOptions.value.includes(department),
  );
  includedDepartmentKeys.value = nextIncluded.length ? nextIncluded : [...departmentOptions.value];
  persistIncludedDepartments();
}

function toggleDepartment(department: string, included: boolean | null) {
  if (included) {
    includedDepartmentKeys.value = [...new Set([...includedDepartmentKeys.value, department])].sort(
      (left, right) => left.localeCompare(right),
    );
  } else {
    includedDepartmentKeys.value = includedDepartmentKeys.value.filter(
      (value) => value !== department,
    );
  }

  persistIncludedDepartments();
}

function toggleAllDepartments(included: boolean | null) {
  includedDepartmentKeys.value = included ? [...departmentOptions.value] : [];
  persistIncludedDepartments();
}

function addBlankTile() {
  tiles.value = [...tiles.value, createBlankTile()];
  persistMachineOrder();
}

function removeBlankTile(id: string) {
  tiles.value = tiles.value.filter((tile) => tile.id !== id);
  if (revealedBlankTileId.value === id) {
    revealedBlankTileId.value = null;
  }
  persistMachineOrder();
}

function handleBlankPressStart(id: string) {
  clearBlankTilePressTimer();
  blankTilePressTimer = setTimeout(() => {
    revealedBlankTileId.value = id;
    blankTilePressTimer = null;
  }, 450);
}

function handleBlankPressCancel() {
  clearBlankTilePressTimer();
}

function clearBlankTilePressTimer() {
  if (!blankTilePressTimer) return;
  clearTimeout(blankTilePressTimer);
  blankTilePressTimer = null;
}

function openSettings() {
  router.push({ name: 'statusSettings' });
}

function openResetOrderConfirm() {
  resetOrderConfirmVisible.value = true;
}

function resetMachineOrder() {
  window.localStorage.removeItem(MACHINE_ORDER_STORAGE_KEY);
  tiles.value = tiles.value
    .filter((tile): tile is MachineInfo => !isBlankTile(tile))
    .sort((a, b) => a.name.localeCompare(b.name));
  resetOrderConfirmVisible.value = false;
}

function isBlankTile(tile: StatusTile): tile is BlankMachineTile {
  return 'blank' in tile && tile.blank === true;
}

function createBlankTile(id = `${BLANK_TILE_PREFIX}${crypto.randomUUID()}`): BlankMachineTile {
  return {
    blank: true,
    id,
    index: -1,
  };
}

function formatDepartmentPercent(value: number): string {
  return `${Math.round(value)}%`;
}

function formatHourlyRate(value: number): string {
  return `$${value.toFixed(2)}`;
}

function getDepartmentPerformanceTone(value: number) {
  return spindleTone(value);
}

function getDepartmentPerformanceTrend(
  previousValue: number | undefined,
  nextValue: number,
): DepartmentPerformanceTrend {
  if (previousValue === undefined) {
    return 'steady';
  }

  if (nextValue > previousValue) {
    return 'up';
  }

  if (nextValue < previousValue) {
    return 'down';
  }

  return 'steady';
}

function trendClass(trend: DepartmentPerformanceTrend): string {
  return `department-performance__trend--${trend}`;
}

function isTotalDepartmentPerformance(entry: DepartmentPerformanceEntry): boolean {
  return entry.department === 'Total';
}
</script>

<style scoped>
/* Fills the window: tiles take the space above the footer and scroll there if they don't fit. */
.container {
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  height: calc(100dvh - var(--v-layout-top, 0px) - var(--v-layout-bottom, 0px));
  padding: 20px;
}

.status-header {
  align-items: baseline;
  display: flex;
  font-variant-numeric: tabular-nums;
  margin: 0 0 10px;
  gap: 8px;
}

.status-header__label {
  color: rgba(var(--v-theme-on-surface), 0.55);
  font-size: 0.625rem;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.status-header__value {
  color: rgba(var(--v-theme-on-surface), 0.87);
  font-size: 1.125rem;
  font-weight: 600;
  line-height: 1;
}

.status-header__incomplete {
  color: #8a6d1d;
  font-size: 0.6875rem;
  font-weight: 600;
}

.v-theme--dark .status-header__incomplete {
  color: #e6c35c;
}

.inner-container {
  align-content: flex-start;
  display: flex;
  flex: 1 1 auto;
  flex-wrap: wrap;
  gap: 8px;
  min-height: 0;
  overflow-y: auto;
}

.status-footer {
  align-items: center;
  display: flex;
  flex: none;
  gap: 8px;
  justify-content: flex-end;
  padding-top: 12px;
}

.machine {
  cursor: grab;
}

.machine--blank {
  height: 78px;
  min-width: 280px;
  max-width: 400px;
}

.machine--dragging {
  cursor: grabbing;
}

.machine--ghost {
  opacity: 0.5;
}

.blank-tile {
  align-items: center;
  border: 1px dashed transparent;
  border-radius: 6px;
  display: flex;
  height: 100%;
  gap: 10px;
  justify-content: center;
  opacity: 0;
  transition:
    opacity 0.15s ease,
    border-color 0.15s ease,
    background-color 0.15s ease;
  width: 100%;
}

.machine--blank-revealed .blank-tile {
  background-color: rgba(var(--v-theme-on-surface), 0.06);
  border-color: rgba(var(--v-theme-error), 0.4);
  opacity: 1;
}

.blank-tile__label {
  color: rgb(var(--v-theme-on-surface-variant));
  font-size: 0.875rem;
  font-weight: 600;
  letter-spacing: 0.02em;
}

.blank-tile__delete {
  border: 0;
  border-radius: 999px;
  background: rgba(var(--v-theme-error), 0.12);
  color: rgb(var(--v-theme-error));
  cursor: pointer;
  font-size: 0.75rem;
  font-weight: 700;
  opacity: 0;
  padding: 4px 10px;
  pointer-events: none;
  visibility: hidden;
  transition:
    opacity 0.15s ease,
    visibility 0s linear 0.15s,
    background-color 0.15s ease;
  transition-delay: 0s;
}

.blank-tile__delete:hover {
  background: rgba(var(--v-theme-error), 0.18);
}

.machine--blank:hover .blank-tile,
.machine--blank:focus-within .blank-tile {
  background-color: rgba(var(--v-theme-on-surface), 0.04);
  border-color: rgba(var(--v-theme-on-surface), 0.18);
  opacity: 1;
}

.machine--blank:hover .blank-tile__delete,
.machine--blank:focus-within .blank-tile__delete,
.machine--blank.machine--blank-revealed .blank-tile__delete {
  opacity: 1;
  pointer-events: auto;
  visibility: visible;
}

.machine--blank:hover .blank-tile__delete,
.machine--blank:focus-within .blank-tile__delete {
  transition-delay: 3s, 3s, 3s;
}

/* Matches the :hover rule's specificity so revealing skips the hover delay even while hovered. */
.machine--blank.machine--blank-revealed .blank-tile__delete {
  transition-delay: 0s, 0s, 0s;
}

.settings-button {
  flex: none;
}

/* One row at any width: the boxes shrink instead of wrapping. */
.department-performance {
  display: flex;
  flex: 1 1 auto;
  flex-wrap: nowrap;
  gap: 8px;
  justify-content: flex-end;
  min-width: 0;
}

.department-performance__item {
  align-items: center;
  display: flex;
  flex: 0 1 88px;
  gap: 8px;
  min-width: 0;
}

.department-performance__item--total {
  flex-basis: 95px;
}

.department-performance__item--total {
  gap: 6px;
}

.department-performance__item--total::before {
  background: rgba(var(--v-theme-on-surface), 0.18);
  border-radius: 999px;
  content: "";
  display: block;
  height: 36px;
  width: 1px;
}

.department-performance__box {
  background: rgb(var(--v-theme-surface));
  border: 1px solid rgba(var(--v-theme-on-surface), 0.14);
  border-bottom: 4px solid var(--department-tone);
  border-radius: 10px;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.08);
  color: rgb(var(--v-theme-on-surface));
  display: flex;
  flex-direction: column;
  font-variant-numeric: tabular-nums;
  font-weight: 700;
  gap: 4px;
  letter-spacing: 0.02em;
  flex: 1 1 auto;
  min-width: 0;
  padding: 6px 10px 5px;
  text-align: center;
}

.department-performance__dot {
  background: var(--department-tone);
  border-radius: 50%;
  flex: none;
  height: 8px;
  width: 8px;
}

.department-performance__trend {
  align-items: center;
  display: flex;
  flex: 0 0 auto;
  height: 16px;
  justify-content: center;
  width: 12px;
}

.department-performance__value-row {
  align-items: center;
  display: flex;
  gap: 5px;
  justify-content: center;
}

.department-performance__trend--up {
  color: rgb(var(--v-theme-rateOk));
}

.department-performance__trend--down {
  color: rgb(var(--v-theme-rateLow));
}

.department-performance__trend--steady {
  color: rgba(var(--v-theme-on-surface), 0.45);
}

.department-performance__trend-glyph {
  display: block;
  font-size: 0.62rem;
  line-height: 1;
  transform: translateY(0.5px);
}

.department-performance__label {
  font-size: 0.58rem;
  font-weight: 600;
  letter-spacing: 0.05em;
  line-height: 1;
  max-width: 100%;
  opacity: 0.7;
  overflow: hidden;
  text-overflow: ellipsis;
  text-transform: uppercase;
  white-space: nowrap;
}

.department-performance__value {
  font-size: 0.85rem;
  line-height: 1;
}

/* The cost summary's rate colors, red for quiet up to blue for busy. Match
   .status-legend__swatch--* in StatusLegend.vue. */
.department-performance__box--turbo {
  --department-tone: rgb(var(--v-theme-rateTurbo));
}

.department-performance__box--high {
  --department-tone: rgb(var(--v-theme-rateGood));
}

.department-performance__box--good {
  --department-tone: rgb(var(--v-theme-rateOk));
}

.department-performance__box--fair {
  --department-tone: rgb(var(--v-theme-rateWarn));
}

.department-performance__box--low {
  --department-tone: rgb(var(--v-theme-rateLow));
}

@media (max-width: 700px) {
  .status-footer,
  .department-performance {
    gap: 4px;
  }

  .department-performance__item--total {
    gap: 4px;
  }

  .department-performance__box {
    padding: 4px 3px 5px;
  }

  .department-performance__label {
    font-size: 0.5rem;
    letter-spacing: 0.02em;
  }

  .department-performance__value {
    font-size: 0.75rem;
  }
}

@media (max-width: 480px) {
  .department-performance__trend {
    display: none;
  }
}
</style>
