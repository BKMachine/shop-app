<template>
  <v-card class="tool-use" rounded="lg">
    <div class="tool-use__toolbar">
      <div>
        <div class="text-title-large">Tool use</div>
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
        <v-btn prepend-icon="mdi-currency-usd" size="small" value="cost">Cost</v-btn>
        <v-btn prepend-icon="mdi-counter" size="small" value="units">Tools</v-btn>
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
          class="tool-use__date"
          density="compact"
          hide-details
          label="From"
          :max="customTo"
          type="date"
          variant="outlined"
        />
        <v-text-field
          v-model="customTo"
          class="tool-use__date"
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

    <div class="tool-use__body">
      <div v-if="loading && !loadedOnce" class="tool-use__loading">
        <BkLogoSpinner />
      </div>

      <v-alert v-if="loadError" class="mx-4 mb-2" density="compact" type="warning" variant="tonal">
        {{ loadError }}
      </v-alert>

      <div class="tool-use__tiles">
        <div v-for="tile in tiles" :key="tile.label" class="tool-use__tile">
          <div class="tool-use__tile-label">{{ tile.label }}</div>
          <div class="tool-use__tile-value" :title="tile.title">{{ tile.value }}</div>
          <div class="tool-use__tile-note">{{ tile.note }}</div>
        </div>
      </div>

      <!-- The categories' colours, which the charts follow, and a filter on them: a click shows or
        hides one, a double click shows only it. -->
      <div class="tool-use__legend">
        <v-chip
          v-for="category in categories"
          :key="category"
          :aria-pressed="isShown(category)"
          :class="['tool-use__legend-chip', { 'tool-use__legend-chip--off': !isShown(category) }]"
          size="small"
          variant="outlined"
          @click="onChipClick(category, $event)"
        >
          <span class="tool-use__swatch" :style="{ background: colorOf(category) }" />
          {{ categoryLabel(category) }}
        </v-chip>
      </div>

      <div v-if="loadedOnce && !hasUse" class="tool-use__empty text-medium-emphasis">
        No tools were taken from stock on these days.
      </div>

      <template v-else>
        <section v-if="isRange" class="tool-use__section">
          <div class="tool-use__section-title">
            Per day
            <span class="text-body-small text-medium-emphasis">Click a day to see its tools</span>
          </div>
          <div class="tool-use__days">
            <Bar :key="`days-${chartTheme}`" :data="dayChartData" :options="dayChartOptions" />
          </div>
        </section>

        <section class="tool-use__section">
          <div class="tool-use__section-title">
            By tool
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
            <span
              v-if="toolView === 'chart' && toolTotals.length > TOP_TOOLS"
              class="text-body-small text-medium-emphasis"
            >
              Top {{ TOP_TOOLS }} of {{ toolTotals.length }}
            </span>
            <v-spacer />
            <v-btn-toggle
              v-model="toolView"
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
            v-if="toolView === 'chart'"
            class="tool-use__tools"
            :style="{ height: `${toolChartHeight}px` }"
          >
            <Bar
              :key="`tools-${chartTheme}`"
              :data="toolChartData"
              :options="toolChartOptions"
              :plugins="[barEndLabels]"
            />
          </div>

          <v-data-table
            v-else
            class="tool-use__table"
            density="compact"
            :headers="TABLE_HEADERS"
            item-value="id"
            :items="toolTotals"
            :items-per-page="-1"
            :sort-by="[{ key: metric === 'cost' ? 'costOut' : 'unitsOut', order: 'desc' }]"
          >
            <template #[`item.item`]="{ item }">
              <span class="tool-use__swatch" :style="{ background: colorOf(item.category) }" />
              <RouterLink
                class="tool-use__link"
                :to="{ name: 'viewTool', params: { id: item.id } }"
              >
                {{ item.item || '—' }}
              </RouterLink>
            </template>
            <template #[`item.description`]="{ item }">
              <span class="tool-use__description" :title="item.description">
                {{ item.description }}
              </span>
            </template>
            <template #[`item.costOut`]="{ item }">{{ formatMoney(item.costOut) }}</template>
            <template #[`item.unitsIn`]="{ item }">{{ item.unitsIn || '—' }}</template>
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
import { useRouter } from 'vue-router';
import { useTheme } from 'vuetify';
import BkLogoSpinner from '@/components/BkLogoSpinner.vue';
import { themedColor } from '@/lib/colors';
import { useChartTheme } from '@/lib/useChartTheme';
import api from '@/plugins/axios';
import { toolCategories } from '@/plugins/toolCategories';

Chart.register(...registerables);

type Preset = 'today' | 'yesterday' | 'week' | 'month' | 'days30' | 'days90' | 'custom';
type Metric = 'cost' | 'units';

interface ToolTotal {
  id: string;
  item: string;
  description: string;
  category: string;
  toolType: string;
  unitsOut: number;
  unitsIn: number;
  costOut: number;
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

// One colour a category, the same on every visit.
const CATEGORY_COLORS: Record<string, string> = {
  milling: '#1e88e5',
  turning: '#7e57c2',
  swiss: '#ec6aa0',
  other: '#8a8a8a',
};
const TOP_TOOLS = 15;
const ROW_HEIGHT = 26;

const TABLE_HEADERS = [
  { title: 'Item', key: 'item' },
  { title: 'Description', key: 'description' },
  { title: 'Type', key: 'toolType' },
  { title: 'Taken', key: 'unitsOut', align: 'end' as const },
  { title: 'Cost', key: 'costOut', align: 'end' as const },
  { title: 'Added', key: 'unitsIn', align: 'end' as const },
];

const theme = useTheme();
const chartTheme = useChartTheme();
const router = useRouter();

const today = ref(DateTime.now().toISODate());
const preset = ref<Preset>('days30');
const metric = ref<Metric>('cost');
const customFrom = ref(DateTime.now().minus({ days: 29 }).toISODate());
const customTo = ref(today.value);
const rows = ref<ToolUseRow[]>([]);
const loading = ref(false);
/** Whether numbers have come back yet: until then the page is empty and shows the big gear. */
const loadedOnce = ref(false);
const loadError = ref('');
const hiddenCategories = ref<Set<string>>(new Set());
const selectedDay = ref<string | null>(null);
const toolView = ref<'chart' | 'table'>('chart');
const loadedRange = ref<{ from: string; to: string }>({ from: today.value, to: today.value });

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

/** The app's categories in their usual order, then any others the history holds. */
const categories = computed<string[]>(() => {
  const extra = new Set(rows.value.map((row) => row.category));
  for (const category of toolCategories) extra.delete(category);
  return [...toolCategories, ...[...extra].sort()];
});

function categoryLabel(category: string): string {
  return category.charAt(0).toUpperCase() + category.slice(1);
}

function colorOf(category: string): string {
  return themedColor(CATEGORY_COLORS[category] ?? '#8a8a8a', theme.current.value.dark);
}

function isShown(category: string): boolean {
  return !hiddenCategories.value.has(category);
}

function toggleCategory(category: string) {
  const hidden = new Set(hiddenCategories.value);
  if (hidden.has(category)) hidden.delete(category);
  // The last one shown stays, or there'd be nothing to look at.
  else if (categories.value.filter(isShown).length > 1) hidden.add(category);
  hiddenCategories.value = hidden;
}

/** How long a click waits to see whether a second makes it a double click. */
const DOUBLE_CLICK_MS = 250;
let pendingToggle: ReturnType<typeof setTimeout> | undefined;

/** A click toggles once no second click follows; a double click shows only that category. */
function onChipClick(category: string, event: MouseEvent | KeyboardEvent) {
  clearTimeout(pendingToggle);
  pendingToggle = undefined;
  if (event instanceof KeyboardEvent || event.detail === 0) return toggleCategory(category);
  if (event.detail >= 2) return showOnly(category);
  pendingToggle = setTimeout(() => {
    pendingToggle = undefined;
    toggleCategory(category);
  }, DOUBLE_CLICK_MS);
}

/** Shows just the one category, or all of them again if it already is the only one. */
function showOnly(category: string) {
  const others = categories.value.filter((name) => name !== category);
  const alone = others.every((name) => !isShown(name));
  hiddenCategories.value = alone ? new Set() : new Set(others);
}

const shownRows = computed(() => rows.value.filter((row) => isShown(row.category)));

const hasUse = computed(() => rows.value.some((row) => row.unitsOut > 0));

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

/** What the charts and tiles measure by: dollars taken, or tools taken. */
function amount(row: { unitsOut: number; costOut: number }): number {
  return metric.value === 'cost' ? row.costOut : row.unitsOut;
}

const dayTotals = computed(() => {
  const totals = new Map<string, number>();
  for (const row of shownRows.value) totals.set(row.day, (totals.get(row.day) ?? 0) + amount(row));
  return totals;
});

/** Each tool taken from stock over the range, or on the day picked, most first. */
const toolTotals = computed<ToolTotal[]>(() => {
  const byTool = new Map<string, ToolTotal>();
  for (const row of shownRows.value) {
    if (selectedDay.value && row.day !== selectedDay.value) continue;
    let total = byTool.get(row.id);
    if (!total) {
      total = {
        id: row.id,
        item: row.item,
        description: row.description,
        category: row.category,
        toolType: row.toolType,
        unitsOut: 0,
        unitsIn: 0,
        costOut: 0,
      };
      byTool.set(row.id, total);
    }
    total.unitsOut += row.unitsOut;
    total.unitsIn += row.unitsIn;
    total.costOut += row.costOut;
  }
  return [...byTool.values()]
    .filter((tool) => tool.unitsOut > 0)
    .sort((a, b) => amount(b) - amount(a) || b.unitsOut - a.unitsOut);
});

const tiles = computed(() => {
  const cost = sum(shownRows.value.map((row) => row.costOut));
  const units = sum(shownRows.value.map((row) => row.unitsOut));
  const total = metric.value === 'cost' ? cost : units;
  const totalTile = {
    label: metric.value === 'cost' ? 'Tools used' : 'Tools taken',
    value: formatMetric(total),
    // The other measure, so both are always in view.
    note: metric.value === 'cost' ? `${formatNumber(units)} tools` : formatMoney(cost),
    title: '',
  };
  const top = selectedDay.value ? undefined : toolTotals.value[0];
  const topTile = {
    label: 'Top tool',
    value: top ? top.item || top.description : '—',
    note: top ? `${formatMetric(amount(top))} · ${top.description}` : 'Nothing yet',
    title: top ? `${top.item} ${top.description}` : '',
  };
  if (!isRange.value) {
    return [
      totalTile,
      {
        label: 'Different tools',
        value: formatNumber(toolTotals.value.length),
        note: 'taken from stock',
        title: '',
      },
      topTile,
    ];
  }
  const workingDays = [...dayTotals.value.entries()].filter(([, dayAmount]) => dayAmount > 0);
  const busiest = workingDays.reduce<[string, number] | null>(
    (most, day) => (!most || day[1] > most[1] ? day : most),
    null,
  );
  return [
    totalTile,
    {
      label: 'Average per working day',
      value: workingDays.length ? formatMetric(total / workingDays.length) : '—',
      note: `${workingDays.length} ${workingDays.length === 1 ? 'day' : 'days'} with tools taken`,
      title: '',
    },
    {
      label: 'Busiest day',
      value: busiest ? formatMetric(busiest[1]) : '—',
      note: busiest ? formatDay(busiest[0], 'cccc, LLL d') : 'Nothing yet',
      title: '',
    },
    topTile,
  ];
});

const surface = computed(() => String(theme.current.value.colors.surface));
const ink = computed(() => (theme.current.value.dark ? '#efefef' : '#191919'));

const dayChartData = computed<ChartData<'bar'>>(() => ({
  labels: days.value.map((day) => formatDay(day, days.value.length > 14 ? 'LLL d' : 'ccc d')),
  datasets: categories.value.filter(isShown).map((category) => {
    const totals = new Map<string, number>();
    for (const row of shownRows.value) {
      if (row.category === category) totals.set(row.day, (totals.get(row.day) ?? 0) + amount(row));
    }
    const color = colorOf(category);
    return {
      label: categoryLabel(category),
      data: days.value.map((day) => totals.get(day) ?? 0),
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

const topTools = computed(() => toolTotals.value.slice(0, TOP_TOOLS));
const toolChartHeight = computed(() => Math.max(topTools.value.length, 3) * ROW_HEIGHT + 24);

function toolLabel(tool: ToolTotal): string {
  const description =
    tool.description.length > 34 ? `${tool.description.slice(0, 33)}…` : tool.description;
  return tool.item ? `${tool.item}  ${description}` : description;
}

const toolChartData = computed<ChartData<'bar'>>(() => ({
  labels: topTools.value.map(toolLabel),
  datasets: [
    {
      label: metric.value === 'cost' ? 'Cost' : 'Tools',
      data: topTools.value.map((tool) => amount(tool)),
      backgroundColor: topTools.value.map((tool) => colorOf(tool.category)),
      borderSkipped: 'start',
      borderRadius: 4,
      maxBarThickness: 18,
    },
  ],
}));

const toolChartOptions = computed<ChartOptions<'bar'>>(() => ({
  indexAxis: 'y',
  responsive: true,
  maintainAspectRatio: false,
  animation: { duration: 250 },
  // Room past the longest bar for its number.
  layout: { padding: { right: 64 } },
  onClick: (_event: ChartEvent, elements: ActiveElement[]) => {
    const tool = elements[0] ? topTools.value[elements[0].index] : undefined;
    if (tool) router.push({ name: 'viewTool', params: { id: tool.id } });
  },
  onHover: (event: ChartEvent, elements: ActiveElement[]) => {
    const target = event.native?.target as HTMLElement | undefined;
    if (target) target.style.cursor = elements.length ? 'pointer' : 'default';
  },
  plugins: {
    legend: { display: false },
    tooltip: {
      callbacks: {
        title: (items) => {
          const tool = topTools.value[items[0]?.dataIndex ?? 0];
          return tool ? `${tool.item} ${tool.description}` : '';
        },
        label: (item) => {
          const tool = topTools.value[item.dataIndex];
          if (!tool) return '';
          return [
            ` ${categoryLabel(tool.category)}${tool.toolType ? ` · ${tool.toolType}` : ''}`,
            ` ${formatNumber(tool.unitsOut)} taken · ${formatMoney(tool.costOut)}`,
            ' Click to open the tool',
          ];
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
  id: 'toolBarEndLabels',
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

function formatDay(day: string, format: string): string {
  return DateTime.fromISO(day).toFormat(format);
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

function formatMetric(value: number): string {
  return metric.value === 'cost' ? formatMoney(value) : formatNumber(value);
}

/** Axis ticks, short once they reach the thousands. */
function formatAxis(value: number): string {
  const compact = value.toLocaleString(undefined, {
    notation: value >= 10000 ? 'compact' : 'standard',
    maximumFractionDigits: 1,
  });
  return metric.value === 'cost' ? `$${compact}` : compact;
}

async function load() {
  const { from, to } = range.value;
  if (!from || !to || from > to) return;
  const id = ++requestId;
  loading.value = true;
  loadError.value = '';
  try {
    const { data } = await api.get<ToolUseRow[]>('/audits/tools/use', { params: { from, to } });
    // A slower answer for a range since changed is left out.
    if (id !== requestId) return;
    rows.value = data;
    if (loadedRange.value.from !== from || loadedRange.value.to !== to) selectedDay.value = null;
    loadedRange.value = { from, to };
    loadedOnce.value = true;
  } catch (error) {
    if (id !== requestId) return;
    console.warn('Unable to load the tool use.', error);
    loadError.value = 'Could not load the tool use.';
  } finally {
    if (id === requestId) loading.value = false;
  }
}

watch(range, load);

onMounted(load);

onBeforeUnmount(() => {
  clearTimeout(pendingToggle);
});
</script>

<style scoped>
.tool-use {
  padding-bottom: 16px;
}

.tool-use__toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  padding: 16px 16px 8px;
}

.tool-use__body {
  position: relative;
  min-height: 280px;
}

/* Dims what's there while new numbers load; the spinner sits near the top so it's in view. */
.tool-use__loading {
  position: absolute;
  inset: 0;
  z-index: 2;
  display: flex;
  justify-content: center;
  align-items: flex-start;
  padding-top: 72px;
  background: rgba(var(--v-theme-surface), 0.7);
}

.tool-use__date {
  max-width: 170px;
}

.tool-use__tiles {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 12px;
  padding: 8px 16px;
}

.tool-use__tile {
  min-width: 0;
  padding: 12px 16px;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 8px;
}

.tool-use__tile-label,
.tool-use__tile-note {
  overflow: hidden;
  font-size: 0.8125rem;
  opacity: 0.7;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tool-use__tile-value {
  overflow: hidden;
  font-size: 1.75rem;
  font-weight: 600;
  line-height: 1.3;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tool-use__legend {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding: 8px 16px;
}

.tool-use__legend-chip--off {
  opacity: 0.45;
}

.tool-use__swatch {
  display: inline-block;
  width: 10px;
  height: 10px;
  margin-right: 6px;
  border-radius: 3px;
  flex-shrink: 0;
}

.tool-use__section {
  padding: 8px 16px 0;
}

.tool-use__section-title {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 40px;
  font-weight: 500;
}

.tool-use__days {
  position: relative;
  height: 280px;
}

.tool-use__tools {
  position: relative;
}

.tool-use__table :deep(td),
.tool-use__table :deep(th) {
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.tool-use__description {
  display: inline-block;
  max-width: 360px;
  overflow: hidden;
  text-overflow: ellipsis;
  vertical-align: bottom;
}

.tool-use__link {
  color: inherit;
}

.tool-use__empty {
  padding: 48px 16px;
  text-align: center;
}
</style>
