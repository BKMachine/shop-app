<template>
  <v-card class="parts-ran" rounded="lg">
    <div class="parts-ran__toolbar">
      <div>
        <div class="text-title-large">Production</div>
        <div class="text-body-small text-medium-emphasis">{{ rangeLabel }}</div>
      </div>
      <v-spacer />
      <v-btn-toggle
        v-model="metric"
        color="primary"
        density="compact"
        mandatory
        rounded="lg"
        variant="outlined"
      >
        <v-btn prepend-icon="mdi-currency-usd" size="small" value="value">Value</v-btn>
        <v-btn prepend-icon="mdi-counter" size="small" value="parts">Parts</v-btn>
      </v-btn-toggle>
      <v-btn-toggle
        v-model="preset"
        color="primary"
        density="compact"
        mandatory
        rounded="lg"
        variant="outlined"
      >
        <v-btn v-for="option in PRESETS" :key="option.value" size="small" :value="option.value">
          {{ option.title }}
        </v-btn>
      </v-btn-toggle>
      <template v-if="preset === 'custom'">
        <v-text-field
          v-model="customFrom"
          class="parts-ran__date"
          density="compact"
          hide-details
          label="From"
          :max="customTo"
          type="date"
          variant="outlined"
        />
        <v-text-field
          v-model="customTo"
          class="parts-ran__date"
          density="compact"
          hide-details
          label="To"
          :max="today"
          :min="customFrom"
          type="date"
          variant="outlined"
        />
      </template>
      <v-btn
        aria-label="Reload"
        icon="mdi-refresh"
        :loading="loading"
        size="small"
        variant="text"
        @click="load"
      />
    </div>

    <!-- Everything under the toolbar, so the range can still be changed while it loads. -->
    <div class="parts-ran__body">
      <div v-if="loading && !loadedOnce" class="parts-ran__loading">
        <BkLogoSpinner />
      </div>

      <v-alert v-if="loadError" class="mx-4 mb-2" density="compact" type="warning" variant="tonal">
        {{ loadError }}
      </v-alert>

      <div class="parts-ran__tiles">
        <div v-for="tile in tiles" :key="tile.label" class="parts-ran__tile">
          <div class="parts-ran__tile-label">{{ tile.label }}</div>
          <div class="parts-ran__tile-value">{{ tile.value }}</div>
          <div class="parts-ran__tile-note">{{ tile.note }}</div>
        </div>
      </div>

      <div v-if="metric === 'value' && notices.length" class="parts-ran__notices">
        <!-- The warnings can be folded away; the count stays so they aren't forgotten. -->
        <div class="parts-ran__notices-bar">
          <v-icon color="warning" icon="mdi-alert-outline" size="18" />
          <span class="text-body-medium">
            {{ notices.length }} {{ notices.length === 1 ? 'warning' : 'warnings' }}
            {{ noticesHidden ? ' hidden' : '' }}
          </span>
          <v-btn
            :prepend-icon="noticesHidden ? 'mdi-eye-outline' : 'mdi-eye-off-outline'"
            size="small"
            variant="text"
            @click="noticesHidden = !noticesHidden"
          >
            {{ noticesHidden ? 'Show' : 'Hide' }}
          </v-btn>
        </div>
        <v-alert
          v-for="notice in noticesHidden ? [] : notices"
          :key="notice.key"
          density="compact"
          :icon="notice.icon"
          type="warning"
          variant="tonal"
        >
          <div class="font-weight-medium">{{ notice.title }}</div>
          <div class="text-body-medium">{{ notice.text }}</div>
        </v-alert>
      </div>

      <!-- The departments' colors, which the charts' marks follow, and a filter on them: a click
        shows or hides one, a double click shows only it. -->
      <div class="parts-ran__legend">
        <v-chip
          v-for="department in departments"
          :key="department"
          :aria-pressed="isShown(department)"
          :class="[
            'parts-ran__legend-chip',
            { 'parts-ran__legend-chip--off': !isShown(department) },
          ]"
          size="small"
          variant="outlined"
          @click="onChipClick(department, $event)"
        >
          <span class="parts-ran__swatch" :style="{ background: colorOf(department) }" />
          {{ department }}
        </v-chip>
      </div>

      <div v-if="!loading && !hasParts" class="parts-ran__empty text-medium-emphasis">
        No parts were recorded for these days.
      </div>

      <template v-else>
        <section v-if="isRange" class="parts-ran__section">
          <div class="parts-ran__section-title">
            Per day
            <span class="text-body-small text-medium-emphasis"
              >Click a day to see its machines</span
            >
          </div>
          <div class="parts-ran__days">
            <Bar :key="`days-${chartTheme}`" :data="dayChartData" :options="dayChartOptions" />
          </div>
        </section>

        <section class="parts-ran__section">
          <div class="parts-ran__section-title">
            By machine
            <v-chip
              v-if="selectedDay"
              closable
              size="small"
              variant="tonal"
              @click:close="selectedDay = null"
            >
              {{ formatDay(selectedDay, 'cccc, LLL d') }}
            </v-chip>
            <span v-else class="text-body-small text-medium-emphasis">{{ rangeLabel }}</span>
            <v-spacer />
            <v-btn-toggle
              v-model="machineView"
              color="primary"
              density="compact"
              mandatory
              rounded="lg"
              variant="outlined"
            >
              <v-btn aria-label="Show as a chart" size="small" title="Chart" value="chart">
                <v-icon icon="mdi-chart-bar" size="18" />
              </v-btn>
              <v-btn aria-label="Show as a table" size="small" title="Table" value="table">
                <v-icon icon="mdi-table" size="18" />
              </v-btn>
            </v-btn-toggle>
          </div>

          <div
            v-if="machineView === 'chart'"
            class="parts-ran__machines"
            :style="{ height: `${machineChartHeight}px` }"
          >
            <Bar
              :key="`machines-${chartTheme}`"
              :data="machineChartData"
              :options="machineChartOptions"
              :plugins="[barEndLabels]"
            />
          </div>

          <v-data-table
            v-else
            class="parts-ran__table"
            density="compact"
            :headers="tableHeaders"
            item-value="id"
            :items="machineTotals"
            :items-per-page="-1"
            show-expand
            :sort-by="[{ key: metric === 'value' ? 'value' : 'count', order: 'desc' }]"
          >
            <template #[`item.value`]="{ item }">{{ formatMoney(item.value) }}</template>
            <template #[`item.perPart`]="{ item }">
              {{ item.perPart === null ? '—' : formatMoney(item.perPart, 2) }}
            </template>
            <template #[`item.unmatched`]="{ item }">
              <span :class="{ 'text-warning': item.unmatched }">
                {{ item.unmatched ? formatNumber(item.unmatched) : '—' }}
              </span>
            </template>
            <template
              #[`item.data-table-expand`]="{ item, internalItem, isExpanded, toggleExpand }"
            >
              <v-btn
                v-if="item.jobs.length"
                :aria-label="isExpanded(internalItem) ? 'Hide jobs' : 'Show jobs'"
                :icon="isExpanded(internalItem) ? 'mdi-chevron-up' : 'mdi-chevron-down'"
                size="small"
                variant="text"
                @click="toggleExpand(internalItem)"
              />
            </template>
            <template #expanded-row="{ columns, item }">
              <tr>
                <td class="parts-ran__jobs" :colspan="columns.length">
                  <div
                    v-for="job in item.jobs"
                    :key="`${job.job}-${job.op}`"
                    class="parts-ran__job"
                  >
                    <span class="font-weight-medium">#{{ job.job }}</span>
                    <span>{{ jobLabel(job) }}</span>
                    <v-spacer />
                    <span>{{ formatNumber(job.parts) }} ×</span>
                    <span class="parts-ran__job-unit">
                      {{ job.unitValue === null ? 'no price' : formatMoney(job.unitValue, 2) }}
                    </span>
                    <span class="parts-ran__job-value">{{ formatMoney(job.value) }}</span>
                    <v-icon
                      v-if="job.shared"
                      color="warning"
                      icon="mdi-call-split"
                      size="small"
                      title="Counted while another task was open on the machine too"
                    />
                    <v-icon
                      v-if="job.mismatched"
                      color="warning"
                      icon="mdi-timer-alert-outline"
                      size="small"
                      :title="`${formatNumber(job.mismatched)} parts ran at a time that doesn't fit the routing`"
                    />
                  </div>
                </td>
              </tr>
            </template>
            <template #[`item.name`]="{ item }">
              <span class="parts-ran__swatch" :style="{ background: colorOf(item.department) }" />
              {{ item.name }}
              <span class="text-medium-emphasis">{{ item.displayName }}</span>
            </template>
            <template #[`item.average`]="{ item }">
              {{ item.average === null ? '—' : formatMetric(item.average, 1) }}
            </template>
            <template #[`item.bestDay`]="{ item }">
              <template v-if="item.bestDay">
                {{ formatMetric(item.bestAmount) }}
                <span class="text-medium-emphasis">on {{ formatDay(item.bestDay, 'LLL d') }}</span>
              </template>
              <template v-else>—</template>
            </template>
            <template #bottom />
          </v-data-table>
        </section>
      </template>
    </div>
  </v-card>
</template>

<script setup lang="ts">
import {
  type ActiveElement,
  Chart,
  type ChartData,
  type ChartEvent,
  type ChartOptions,
  type Plugin,
  registerables,
} from 'chart.js';

import { DateTime } from 'luxon';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { Bar } from 'vue-chartjs';
import { useTheme } from 'vuetify';
import BkLogoSpinner from '@/components/BkLogoSpinner.vue';
import { themedColor } from '@/lib/colors';
import { useChartTheme } from '@/lib/useChartTheme';
import api, { statusApi } from '@/plugins/axios';
import {
  departmentsLoaded as appDepartmentsLoaded,
  isDepartmentNameShown,
  shownDepartments as shownAppDepartments,
} from '@/state/departmentFilter';

Chart.register(...registerables);

type Preset = 'today' | 'yesterday' | 'week' | 'month' | 'days30' | 'days90' | 'custom';

type Metric = 'value' | 'parts';

interface JobParts {
  job: number;
  part: string;
  op: number | null;
  operation: string;
  parts: number;
  value: number;
  /** The op's routing minutes a part, or null when it has none. */
  minutes: number | null;
  /** Null when the part has no price or cycle time, or the op isn't on its routing any more. */
  unitValue: number | null;
  /** Counted while another task was open on the machine too, so each count went to both. */
  shared: boolean;
  /** Parts whose machine time fit none of the open ops, so were valued at the closest. */
  mismatched: number;
  /** The machine time of the mismatched parts, in milliseconds. */
  mismatchedMs: number;
}

interface PartsRanRow {
  day: string;
  id: string;
  name: string;
  department: string;
  count: number;
  /** Dollars, from the tasks open as the parts ran. */
  value: number;
  /** Parts counted with no task open, so with no value. */
  unmatched: number;
  jobs: JobParts[];
}

interface MachineTotal {
  id: string;
  name: string;
  displayName: string;
  department: string;
  count: number;
  value: number;
  unmatched: number;
  /** Dollars a part, over the parts that were valued. */
  perPart: number | null;
  jobs: JobParts[];
  /** Over the days it ran parts, or null if it ran none. */
  average: number | null;
  daysRunning: number;
  bestDay: string | null;
  bestAmount: number;
}

const PRESETS: { title: string; value: Preset }[] = [
  { title: 'Today', value: 'today' },
  { title: 'Yesterday', value: 'yesterday' },
  { title: '7 days', value: 'week' },
  { title: 'This month', value: 'month' },
  { title: '30 days', value: 'days30' },
  { title: '90 days', value: 'days90' },
  { title: 'Custom', value: 'custom' },
];

// Each department's colour comes from Settings > Departments; dark mode lightens dark ones.
const OTHER_COLOR = '#8a8a8a';
// Counts for a day that is still going are reloaded this often.
const REFRESH_MS = 60 * 1000;

const theme = useTheme();
const chartTheme = useChartTheme();

const today = ref(DateTime.now().toISODate());
const preset = ref<Preset>('week');
const metric = ref<Metric>('value');
const customFrom = ref(DateTime.now().minus({ days: 13 }).toISODate());
const customTo = ref(today.value);
const rows = ref<PartsRanRow[]>([]);
const machines = ref<MachineInfo[]>([]);
const loading = ref(false);
/** Whether counts have come back yet: until then the page is empty and shows the big gear. */
const loadedOnce = ref(false);
const loadError = ref('');
const hiddenDepartments = ref<Set<string>>(new Set());
const selectedDay = ref<string | null>(null);
const machineView = ref<'chart' | 'table'>('chart');
// Remembered on this device, so someone who has read the warnings can keep them folded away.
const NOTICES_HIDDEN_STORAGE_KEY = 'parts-ran-notices-hidden';
const noticesHidden = ref(window.localStorage.getItem(NOTICES_HIDDEN_STORAGE_KEY) === 'true');
watch(noticesHidden, (hidden) => {
  window.localStorage.setItem(NOTICES_HIDDEN_STORAGE_KEY, String(hidden));
});
// The days the rows are for, set when they arrive so the charts never mix ranges.
const loadedRange = ref<{ from: string; to: string }>({ from: today.value, to: today.value });

let refreshTimer: ReturnType<typeof setInterval> | undefined;
let requestId = 0;

const range = computed(() => {
  const now = DateTime.fromISO(today.value);
  const iso = (date: DateTime) => date.toISODate() ?? today.value;
  switch (preset.value) {
    case 'today':
      return { from: today.value, to: today.value };
    case 'yesterday':
      return { from: iso(now.minus({ days: 1 })), to: iso(now.minus({ days: 1 })) };
    case 'week':
      return { from: iso(now.minus({ days: 6 })), to: today.value };
    case 'month':
      return { from: iso(now.startOf('month')), to: today.value };
    case 'days30':
      return { from: iso(now.minus({ days: 29 })), to: today.value };
    case 'days90':
      return { from: iso(now.minus({ days: 89 })), to: today.value };
    case 'custom':
      return { from: customFrom.value, to: customTo.value };
  }
  return { from: today.value, to: today.value };
});

const days = computed<string[]>(() => {
  const list: string[] = [];
  const last = DateTime.fromISO(loadedRange.value.to);
  for (
    let day = DateTime.fromISO(loadedRange.value.from);
    day <= last;
    day = day.plus({ days: 1 })
  ) {
    list.push(day.toISODate() ?? '');
  }
  return list;
});

const isRange = computed(() => days.value.length > 1);

const rangeLabel = computed(() => {
  const { from, to } = loadedRange.value;
  if (from === to) return formatDay(from, 'cccc, LLL d, yyyy');
  return `${formatDay(from, 'LLL d')} – ${formatDay(to, 'LLL d, yyyy')}`;
});

const machineById = computed(() => new Map(machines.value.map((m) => [m.id, m])));

function departmentOf(id: string, fallback: string): string {
  return machineById.value.get(id)?.department.trim() || fallback || 'Unassigned';
}

/** Every department, in a fixed order, so each keeps its colour whatever is filtered out. */
const departments = computed<string[]>(() => {
  const names = new Set(machines.value.map((m) => m.department.trim() || 'Unassigned'));
  for (const row of rows.value) names.add(departmentOf(row.id, row.department));
  return [...names].sort((a, b) => a.localeCompare(b));
});

/** Department colours from the database, by name. */
const departmentColors = ref(new Map<string, string>());

async function loadDepartmentColors() {
  try {
    const { data } = await api.get<Department[]>('/departments');
    departmentColors.value = new Map(
      data.filter((item) => item.color).map((item) => [item.name, item.color as string]),
    );
  } catch {
    // The chart still draws, every department in the neutral colour.
  }
}

function colorOf(department: string): string {
  const color = departmentColors.value.get(department);
  if (department === 'Unassigned' || !color) return OTHER_COLOR;
  return themedColor(color, theme.current.value.dark);
}

/**
 * The chips start from the app bar's department filter: a department it leaves out starts hidden
 * when it first appears, and all of them start over when the filter changes. They still toggle
 * here as before, for this visit only.
 */
const seededDepartments = new Set<string>();
watch(
  [departments, shownAppDepartments, appDepartmentsLoaded],
  ([names], [, previousShown]) => {
    if (!appDepartmentsLoaded.value) return;
    const filterChanged =
      previousShown !== undefined && previousShown !== shownAppDepartments.value;
    if (filterChanged) seededDepartments.clear();
    const fresh = names.filter((name) => !seededDepartments.has(name));
    if (!fresh.length) return;
    const hidden = new Set(filterChanged ? [] : hiddenDepartments.value);
    for (const name of fresh) {
      seededDepartments.add(name);
      if (!isDepartmentNameShown(name)) hidden.add(name);
      else hidden.delete(name);
    }
    hiddenDepartments.value = hidden;
  },
  { immediate: true },
);

function isShown(department: string): boolean {
  return !hiddenDepartments.value.has(department);
}

function toggleDepartment(department: string) {
  const hidden = new Set(hiddenDepartments.value);
  if (hidden.has(department)) hidden.delete(department);
  // The last one shown stays, or there'd be nothing to look at.
  else if (departments.value.filter(isShown).length > 1) hidden.add(department);
  hiddenDepartments.value = hidden;
}

/** How long a click waits to see whether a second makes it a double click. */
const DOUBLE_CLICK_MS = 250;
let pendingToggle: ReturnType<typeof setTimeout> | undefined;

/**
 * A click shows or hides a department once no second click follows; a double click shows only it,
 * without the single click's toggle first. A key press (Enter or Space) toggles straight away.
 */
function onChipClick(department: string, event: MouseEvent | KeyboardEvent) {
  clearTimeout(pendingToggle);
  pendingToggle = undefined;
  if (event instanceof KeyboardEvent || event.detail === 0) return toggleDepartment(department);
  if (event.detail >= 2) return showOnly(department);
  pendingToggle = setTimeout(() => {
    pendingToggle = undefined;
    toggleDepartment(department);
  }, DOUBLE_CLICK_MS);
}

/** Shows just the one department, or all of them again if it already is the only one. */
function showOnly(department: string) {
  const others = departments.value.filter((name) => name !== department);
  const alone = others.every((name) => !isShown(name));
  hiddenDepartments.value = alone ? new Set() : new Set(others);
}

/** The rows for the departments shown, each under its machine's department now. */
const shownRows = computed(() =>
  rows.value
    .map((row) => ({ ...row, department: departmentOf(row.id, row.department) }))
    .filter((row) => isShown(row.department)),
);

const hasParts = computed(() => rows.value.some((row) => row.count > 0));

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

/** What the charts and tiles measure a row by. */
function amount(row: { count: number; value: number }): number {
  return metric.value === 'value' ? row.value : row.count;
}

const dayTotals = computed(() => {
  const totals = new Map<string, number>();
  for (const row of shownRows.value) totals.set(row.day, (totals.get(row.day) ?? 0) + amount(row));
  return totals;
});

/** Adds up the parts of the same op of the same job. */
function mergeJobs(into: JobParts[], jobs: JobParts[]) {
  for (const job of jobs) {
    const same = into.find((other) => other.job === job.job && other.op === job.op);
    if (same) {
      same.parts += job.parts;
      same.value += job.value;
      same.shared ||= job.shared;
      same.mismatched += job.mismatched;
      same.mismatchedMs += job.mismatchedMs;
    } else {
      into.push({ ...job });
    }
  }
}

/** Each machine's parts over the range, or on one day. Machines running none are listed too. */
function totalsFor(focus: string | null): MachineTotal[] {
  const byMachine = new Map<string, MachineTotal>();
  const entry = (id: string, name: string, department: string): MachineTotal => {
    let total = byMachine.get(id);
    if (!total) {
      const machine = machineById.value.get(id);
      total = {
        id,
        name: machine?.name ?? name,
        displayName:
          machine?.displayName && machine.displayName !== machine.name ? machine.displayName : '',
        department,
        count: 0,
        value: 0,
        unmatched: 0,
        perPart: null,
        jobs: [],
        average: null,
        daysRunning: 0,
        bestDay: null,
        bestAmount: 0,
      };
      byMachine.set(id, total);
    }
    return total;
  };

  for (const machine of machines.value) {
    const department = machine.department.trim() || 'Unassigned';
    if (isShown(department)) entry(machine.id, machine.name, department);
  }
  for (const row of shownRows.value) {
    if (focus && row.day !== focus) continue;
    const total = entry(row.id, row.name, row.department);
    total.count += row.count;
    total.value += row.value;
    total.unmatched += row.unmatched;
    mergeJobs(total.jobs, row.jobs);
    if (row.count > 0) total.daysRunning += 1;
    if (amount(row) > total.bestAmount) {
      total.bestAmount = amount(row);
      total.bestDay = row.day;
    }
  }
  for (const total of byMachine.values()) {
    total.average = total.daysRunning ? amount(total) / total.daysRunning : null;
    const valued = total.count - total.unmatched;
    total.perPart = valued > 0 && total.value > 0 ? total.value / valued : null;
    total.jobs.sort((a, b) => b.value - a.value || b.parts - a.parts);
  }
  return [...byMachine.values()].sort(
    (a, b) => amount(b) - amount(a) || b.count - a.count || a.name.localeCompare(b.name),
  );
}

const rangeTotals = computed(() => totalsFor(null));
/** What the machine chart and table show: the day picked, or else the range. */
const machineTotals = computed(() =>
  selectedDay.value ? totalsFor(selectedDay.value) : rangeTotals.value,
);

const tiles = computed(() => {
  const total = sum([...dayTotals.value.values()]);
  const parts = sum(shownRows.value.map((row) => row.count));
  const value = sum(shownRows.value.map((row) => row.value));
  const running = rangeTotals.value.filter((m) => m.count > 0);
  const top = rangeTotals.value[0];
  const topTile = {
    label: 'Top machine',
    value: top && amount(top) ? top.name : '—',
    note: top && amount(top) ? formatMetric(amount(top)) : 'Nothing yet',
  };
  const totalTile = {
    label: metric.value === 'value' ? 'Total value' : 'Total parts',
    value: formatMetric(total),
    // The other measure, so both are always in view.
    note: metric.value === 'value' ? `${formatNumber(parts)} parts` : formatMoney(value),
  };

  if (!isRange.value) {
    return [
      totalTile,
      {
        label: 'Machines running parts',
        value: formatNumber(running.length),
        note: `of ${formatNumber(rangeTotals.value.length)}`,
      },
      topTile,
    ];
  }

  const workingDays = [...dayTotals.value.entries()].filter(([, dayAmount]) => dayAmount > 0);
  const best = workingDays.reduce<[string, number] | null>(
    (most, day) => (!most || day[1] > most[1] ? day : most),
    null,
  );
  return [
    totalTile,
    {
      label: 'Average per working day',
      value: workingDays.length ? formatMetric(total / workingDays.length) : '—',
      note: `${workingDays.length} ${workingDays.length === 1 ? 'day' : 'days'} with ${
        metric.value === 'value' ? 'value' : 'parts'
      }`,
    },
    {
      label: 'Best day',
      value: best ? formatMetric(best[1]) : '—',
      note: best ? formatDay(best[0], 'cccc, LLL d') : 'Nothing yet',
    },
    topTile,
  ];
});

/** What the value leaves out, or may count twice, so it can be put right. */
const notices = computed(() => {
  const list: { key: string; icon: string; title: string; text: string }[] = [];
  const machinesOf = (totals: MachineTotal[]) => {
    const names = totals.map((m) => m.name);
    return names.length > 6
      ? `${names.slice(0, 6).join(', ')} and ${names.length - 6} more`
      : names.join(', ');
  };

  const unmatched = rangeTotals.value.filter((m) => m.unmatched > 0);
  if (unmatched.length) {
    list.push({
      key: 'unmatched',
      icon: 'mdi-link-variant-off',
      title: `${formatNumber(sum(unmatched.map((m) => m.unmatched)))} parts with no task open`,
      text: `Counted on ${machinesOf(unmatched)} with no job started on the machine, so they have no value.`,
    });
  }

  const shared = rangeTotals.value.filter((m) => m.jobs.some((job) => job.shared));
  if (shared.length) {
    const detail = shared
      .slice(0, 4)
      .map(
        (m) =>
          `${m.name} (${m.jobs
            .filter((job) => job.shared)
            .map((job) => `#${job.job}${job.op ? ` op ${job.op}` : ''}`)
            .join(', ')})`,
      )
      .join('; ');
    list.push({
      key: 'shared',
      icon: 'mdi-call-split',
      title: 'Counted with more than one task open',
      text: `Each count was valued as all the open ops together: ${detail}${
        shared.length > 4 ? ` and ${shared.length - 4} more` : ''
      }. End a task when its op is done.`,
    });
  }

  const mismatched = rangeTotals.value.flatMap((m) =>
    m.jobs.filter((job) => job.mismatched > 0).map((job) => ({ machine: m, job })),
  );
  if (mismatched.length) {
    const detail = mismatched
      .sort((a, b) => b.job.mismatched - a.job.mismatched)
      .slice(0, 4)
      .map(({ machine, job }) => {
        const ran = job.mismatchedMs / job.mismatched / 60000;
        const routing = job.minutes ?? 0;
        const times = Math.round(ran / routing);
        // A count taking a whole number of routing cycles looks like one count a cycle.
        const hint =
          times >= 2 && Math.abs(ran / routing - times) <= 0.2 * times
            ? `, about ${times} parts per cycle`
            : '';
        return `${machine.name} #${job.job}${job.op ? ` op ${job.op}` : ''} ran ${formatMinutes(ran)} a part, routing ${formatMinutes(routing)}${hint}`;
      })
      .join('; ');
    list.push({
      key: 'mismatched',
      icon: 'mdi-timer-alert-outline',
      title: `${formatNumber(sum(mismatched.map(({ job }) => job.mismatched)))} parts ran at a time that doesn't fit the routing`,
      text: `Valued at the routing all the same: ${detail}${
        mismatched.length > 4 ? ` and ${mismatched.length - 4} more` : ''
      }. Check the op's cycle time, and that the program counts each part it runs.`,
    });
  }

  const unpriced = new Map<number, JobParts>();
  for (const machine of rangeTotals.value) {
    for (const job of machine.jobs) {
      if (job.unitValue === null && job.parts > 0) unpriced.set(job.job, job);
    }
  }
  if (unpriced.size) {
    list.push({
      key: 'unpriced',
      icon: 'mdi-currency-usd-off',
      title: `${unpriced.size} ${unpriced.size === 1 ? 'job has' : 'jobs have'} no value a part`,
      text: `${[...unpriced.values()]
        .map((job) => `#${job.job} ${job.part}`)
        .join(', ')}: the part has no price or cycle time, or the op isn't on its routing.`,
    });
  }
  return list;
});

const surface = computed(() => String(theme.current.value.colors.surface));
const ink = computed(() => (theme.current.value.dark ? '#efefef' : '#191919'));

const dayChartData = computed<ChartData<'bar'>>(() => ({
  labels: days.value.map((day) => formatDay(day, days.value.length > 14 ? 'LLL d' : 'ccc d')),
  datasets: departments.value.filter(isShown).map((department) => {
    const counts = new Map<string, number>();
    for (const row of shownRows.value) {
      if (row.department === department)
        counts.set(row.day, (counts.get(row.day) ?? 0) + amount(row));
    }
    const color = colorOf(department);
    return {
      label: department,
      data: days.value.map((day) => counts.get(day) ?? 0),
      // Days other than the one picked fade back, so it stands out.
      backgroundColor: days.value.map((day) =>
        selectedDay.value && day !== selectedDay.value ? `${color}55` : color,
      ),
      // A line of the card's colour on top of each segment parts it from the one above.
      borderColor: surface.value,
      borderWidth: { top: 2, right: 0, bottom: 0, left: 0 },
      borderSkipped: 'start',
      borderRadius: 4,
      maxBarThickness: 28,
    };
  }),
}));

const dayChartOptions = computed<ChartOptions<'bar'>>(() => ({
  responsive: true,
  maintainAspectRatio: false,
  animation: { duration: 250 },
  onClick: (_event: ChartEvent, elements: ActiveElement[]) => {
    const day = elements[0] ? days.value[elements[0].index] : undefined;
    if (day) selectedDay.value = selectedDay.value === day ? null : day;
  },
  onHover: (event: ChartEvent, elements: ActiveElement[]) => {
    const target = event.native?.target as HTMLElement | undefined;
    if (target) target.style.cursor = elements.length ? 'pointer' : 'default';
  },
  interaction: { mode: 'index', intersect: false },
  plugins: {
    legend: { display: false },
    tooltip: {
      filter: (item) => Number(item.raw) > 0,
      itemSort: (a, b) => Number(b.raw) - Number(a.raw),
      callbacks: {
        title: (items) => formatDay(days.value[items[0]?.dataIndex ?? 0] ?? '', 'cccc, LLL d'),
        label: (item) => ` ${item.dataset.label}: ${formatMetric(Number(item.raw))}`,
        footer: (items) => {
          const day = days.value[items[0]?.dataIndex ?? 0] ?? '';
          return `Total: ${formatMetric(dayTotals.value.get(day) ?? 0)}`;
        },
      },
    },
  },
  scales: {
    x: { stacked: true, grid: { display: false } },
    y: {
      stacked: true,
      beginAtZero: true,
      border: { display: false },
      ticks: { precision: 0, maxTicksLimit: 6, callback: (tick) => formatAxis(Number(tick)) },
    },
  },
}));

const ROW_HEIGHT = 26;
const machineChartHeight = computed(
  () => Math.max(machineTotals.value.length, 3) * ROW_HEIGHT + 24,
);

const machineChartData = computed<ChartData<'bar'>>(() => ({
  labels: machineTotals.value.map((m) => m.name),
  datasets: [
    {
      label: metric.value === 'value' ? 'Value' : 'Parts',
      data: machineTotals.value.map((m) => amount(m)),
      backgroundColor: machineTotals.value.map((m) => colorOf(m.department)),
      borderSkipped: 'start',
      borderRadius: 4,
      maxBarThickness: 18,
    },
  ],
}));

const machineChartOptions = computed<ChartOptions<'bar'>>(() => ({
  indexAxis: 'y',
  responsive: true,
  maintainAspectRatio: false,
  animation: { duration: 250 },
  // Room past the longest bar for its number.
  layout: { padding: { right: 64 } },
  plugins: {
    legend: { display: false },
    tooltip: {
      callbacks: {
        title: (items) => {
          const machine = machineTotals.value[items[0]?.dataIndex ?? 0];
          if (!machine) return '';
          return machine.displayName ? `${machine.name} · ${machine.displayName}` : machine.name;
        },
        label: (item) => {
          const machine = machineTotals.value[item.dataIndex];
          if (!machine) return '';
          const lines = [
            ` ${machine.department}`,
            ` ${formatNumber(machine.count)} parts · ${formatMoney(machine.value)}`,
          ];
          if (!selectedDay.value && isRange.value && machine.average !== null) {
            lines.push(
              ` ${formatMetric(machine.average, 1)} a day over ${machine.daysRunning} days`,
            );
          }
          for (const job of machine.jobs.slice(0, 6)) {
            const unit = job.unitValue === null ? 'no price' : formatMoney(job.unitValue, 2);
            const marks = `${job.shared ? ' (shared)' : ''}${job.mismatched ? " (time doesn't fit routing)" : ''}`;
            lines.push(
              ` #${job.job} ${jobLabel(job)}: ${formatNumber(job.parts)} × ${unit}${marks}`,
            );
          }
          if (machine.jobs.length > 6) lines.push(` and ${machine.jobs.length - 6} more jobs`);
          if (machine.unmatched)
            lines.push(` ${formatNumber(machine.unmatched)} parts with no task open`);
          return lines;
        },
      },
    },
  },
  scales: {
    x: {
      beginAtZero: true,
      border: { display: false },
      ticks: { precision: 0, maxTicksLimit: 6, callback: (tick) => formatAxis(Number(tick)) },
    },
    y: { grid: { display: false }, ticks: { autoSkip: false } },
  },
}));

/** Each bar's number just past its end, in the text colour. */
const barEndLabels: Plugin<'bar'> = {
  id: 'barEndLabels',
  afterDatasetsDraw(chart) {
    const { ctx } = chart;
    const meta = chart.getDatasetMeta(0);
    ctx.save();
    ctx.fillStyle = ink.value;
    ctx.font = `600 12px ${Chart.defaults.font.family}`;
    ctx.textBaseline = 'middle';
    meta.data.forEach((bar, index) => {
      const value = Number(chart.data.datasets[0]?.data[index] ?? 0);
      ctx.fillText(formatMetric(value), bar.x + 6, bar.y);
    });
    ctx.restore();
  },
};

const tableHeaders = computed(() => [
  { title: 'Machine', key: 'name' },
  { title: 'Parts', key: 'count', align: 'end' as const },
  { title: 'Value', key: 'value', align: 'end' as const },
  { title: 'A part', key: 'perPart', align: 'end' as const },
  { title: 'No task', key: 'unmatched', align: 'end' as const },
  ...(isRange.value && !selectedDay.value
    ? [
        { title: 'Average a day', key: 'average', align: 'end' as const },
        { title: 'Best day', key: 'bestDay', align: 'end' as const },
      ]
    : []),
  { title: '', key: 'data-table-expand' },
]);

function jobLabel(job: JobParts): string {
  const op = job.op ? `op ${job.op}${job.operation ? ` ${job.operation}` : ''}` : 'whole job';
  return `${job.part} · ${op}`;
}

function formatDay(day: string, format: string): string {
  return DateTime.fromISO(day).toFormat(format);
}

/** Minutes as m:ss, or h:mm:ss from an hour. */
function formatMinutes(minutes: number): string {
  const seconds = Math.round(minutes * 60);
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const ss = String(seconds % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

function formatNumber(value: number, digits = 0): string {
  return value.toLocaleString(undefined, { maximumFractionDigits: digits });
}

function formatMoney(value: number, digits = 0): string {
  return value.toLocaleString(undefined, {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

/** A number in what the charts measure: dollars or parts. */
function formatMetric(value: number, digits = 0): string {
  return metric.value === 'value' ? formatMoney(value) : formatNumber(value, digits);
}

/** Axis ticks, short once they reach the thousands. */
function formatAxis(value: number): string {
  const compact = value.toLocaleString(undefined, {
    notation: value >= 10000 ? 'compact' : 'standard',
    maximumFractionDigits: 1,
  });
  return metric.value === 'value' ? `$${compact}` : compact;
}

async function load() {
  const { from, to } = range.value;
  if (!from || !to || from > to) return;
  const id = ++requestId;
  loading.value = true;
  loadError.value = '';
  try {
    const [{ data }, { data: machineList }] = await Promise.all([
      statusApi.get<{ parts: PartsRanRow[] }>('/stats/parts-ran', { params: { from, to } }),
      statusApi.get<MachineInfo[]>('/machines'),
    ]);
    // A slower answer for a range since changed is left out.
    if (id !== requestId) return;
    rows.value = data.parts;
    machines.value = machineList;
    if (loadedRange.value.from !== from || loadedRange.value.to !== to) selectedDay.value = null;
    loadedRange.value = { from, to };
    loadedOnce.value = true;
  } catch (error) {
    if (id !== requestId) return;
    console.warn('Unable to load the parts ran.', error);
    loadError.value = 'Could not load the part counts from the status server.';
  } finally {
    if (id === requestId) loading.value = false;
  }
}

/** Keeps a range ending today up to date, and moves "today" on past midnight. */
function refresh() {
  const now = DateTime.now().toISODate();
  if (now !== today.value) today.value = now;
  else if (range.value.to === today.value) load();
}

watch(range, load);

onMounted(() => {
  load();
  void loadDepartmentColors();
  refreshTimer = setInterval(refresh, REFRESH_MS);
});

onBeforeUnmount(() => {
  clearInterval(refreshTimer);
  clearTimeout(pendingToggle);
});
</script>

<style scoped>
.parts-ran {
  padding-bottom: 16px;
}

.parts-ran__toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  padding: 16px 16px 8px;
}

.parts-ran__body {
  position: relative;
  min-height: 280px;
}

/* Dims what's there while new numbers load; the spinner sits near the top so it's in view. */
.parts-ran__loading {
  position: absolute;
  inset: 0;
  z-index: 2;
  display: flex;
  justify-content: center;
  align-items: flex-start;
  padding-top: 72px;
  background: rgba(var(--v-theme-surface), 0.7);
}

.parts-ran__date {
  max-width: 170px;
}

.parts-ran__tiles {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 12px;
  padding: 8px 16px;
}

.parts-ran__tile {
  padding: 12px 16px;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 8px;
}

.parts-ran__tile-label,
.parts-ran__tile-note {
  font-size: 0.8125rem;
  opacity: 0.7;
}

.parts-ran__tile-value {
  font-size: 1.75rem;
  font-weight: 600;
  line-height: 1.3;
}

.parts-ran__notices {
  display: grid;
  gap: 8px;
  padding: 8px 16px;
}

.parts-ran__notices-bar {
  display: flex;
  align-items: center;
  gap: 8px;
}

/* Outranks Vuetify's own cell padding. */
.parts-ran__table td.parts-ran__jobs {
  padding: 4px 16px 8px 40px;
}

.parts-ran__job {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 28px;
  font-size: 0.8125rem;
  font-variant-numeric: tabular-nums;
}

.parts-ran__job-unit {
  min-width: 72px;
  opacity: 0.7;
}

.parts-ran__job-value {
  min-width: 80px;
  font-weight: 600;
  text-align: right;
}

.parts-ran__legend {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding: 8px 16px;
}

.parts-ran__legend-chip--off {
  opacity: 0.45;
}

.parts-ran__swatch {
  display: inline-block;
  width: 10px;
  height: 10px;
  margin-right: 6px;
  border-radius: 3px;
  flex-shrink: 0;
}

.parts-ran__section {
  padding: 8px 16px 0;
}

.parts-ran__section-title {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 40px;
  font-weight: 500;
}

.parts-ran__days {
  position: relative;
  height: 280px;
}

.parts-ran__machines {
  position: relative;
}

.parts-ran__table :deep(td),
.parts-ran__table :deep(th) {
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.parts-ran__empty {
  padding: 48px 16px;
  text-align: center;
}
</style>
