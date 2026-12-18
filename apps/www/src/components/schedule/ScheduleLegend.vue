<template>
  <v-card class="schedule-key" width="540">
    <v-card-title class="schedule-key__title">What the colors mean</v-card-title>
    <v-card-text class="schedule-key__body">
      <!-- One booking with everything that can show at once, each part called out. -->
      <div ref="figure" class="schedule-key__figure">
        <div class="schedule-key__row">
          <span
            v-for="callout in topCallouts"
            :key="callout.key"
            :ref="(el) => setLabel(callout.key, el)"
            :class="labelClass(callout.key)"
            :style="{ left: `${labelLeft[callout.key] ?? 0}px` }"
            @mouseenter="focusCallout(callout.key)"
            @mouseleave="active = null"
          >
            {{ callout.label }}
          </span>
        </div>

        <div class="schedule-key__middle">
          <span
            :ref="(el) => setLabel('stripe', el)"
            :class="[labelClass('stripe'), 'schedule-key__label--side schedule-key__label--left']"
            @mouseenter="focusCallout('stripe')"
            @mouseleave="active = null"
          >
            Customer color
          </span>
          <div ref="tile" class="schedule-key__tile">
            <ScheduleTile
              clipped-end
              :entry="mainEntry"
              resizable
              :today="today"
              :width="MAIN_WIDTH"
            />
          </div>
          <span
            :ref="(el) => setLabel('clipped', el)"
            :class="[labelClass('clipped'), 'schedule-key__label--side']"
            @mouseenter="focusCallout('clipped')"
            @mouseleave="active = null"
          >
            Runs past the dates shown
          </span>
        </div>

        <div class="schedule-key__row">
          <span
            v-for="callout in bottomCallouts"
            :key="callout.key"
            :ref="(el) => setLabel(callout.key, el)"
            :class="labelClass(callout.key)"
            :style="{ left: `${labelLeft[callout.key] ?? 0}px` }"
            @mouseenter="focusCallout(callout.key)"
            @mouseleave="active = null"
          >
            {{ callout.label }}
          </span>
        </div>

        <svg
          aria-hidden="true"
          class="schedule-key__lines"
          :height="size.height"
          :width="size.width"
        >
          <template v-for="line in lines" :key="line.key">
            <rect
              v-if="active === line.key"
              class="schedule-key__highlight"
              :height="line.box.height + 4"
              rx="4"
              :width="line.box.width + 4"
              :x="line.box.x - 2"
              :y="line.box.y - 2"
            />
            <line
              :class="['schedule-key__line', { 'schedule-key__line--active': active === line.key }]"
              :x1="line.x1"
              :x2="line.x2"
              :y1="line.y1"
              :y2="line.y2"
            />
            <circle
              :class="['schedule-key__dot', { 'schedule-key__dot--active': active === line.key }]"
              :cx="line.x2"
              :cy="line.y2"
              r="2.5"
            />
          </template>
        </svg>
      </div>

      <!-- What can't share one booking: one small sample each. -->
      <p class="schedule-key__heading">Border: does it finish by the due date?</p>
      <div class="schedule-key__grid">
        <div v-for="sample in borderSamples" :key="sample.label" class="schedule-key__sample">
          <div class="schedule-key__mini">
            <ScheduleTile :entry="sample.entry" :today="today" :width="MINI_WIDTH" />
          </div>
          {{ sample.label }}
        </div>
      </div>

      <p class="schedule-key__heading">Also</p>
      <div class="schedule-key__grid">
        <div v-for="sample in otherSamples" :key="sample.label" class="schedule-key__sample">
          <div class="schedule-key__mini">
            <ScheduleTile :entry="sample.entry" :today="today" :width="MINI_WIDTH" />
          </div>
          {{ sample.label }}
        </div>
        <div class="schedule-key__sample">
          <div class="schedule-key__mini schedule-key__mini--icon">
            <v-icon color="warning" icon="mdi-calendar-alert" size="20" />
          </div>
          By a machine: running a different job than scheduled today
        </div>
      </div>
    </v-card-text>
  </v-card>
</template>

<script setup lang="ts">
import { addDays, dayKeyOf, SCHEDULE_TIGHT_SLACK_DAYS } from '@repo/utilities/schedule';
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import ScheduleTile from '@/components/schedule/ScheduleTile.vue';
import { useCustomerStore } from '@/stores/customer_store';

type SampleEntry = Pick<ScheduleEntry, 'start' | 'days' | 'job' | 'op' | 'operation'>;
type CalloutKey =
  | 'stripe'
  | 'rush'
  | 'job'
  | 'op'
  | 'customer'
  | 'part'
  | 'border'
  | 'days'
  | 'clipped'
  | 'resize';
interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Wide enough for the customer, part number and "days left" column. */
const MAIN_WIDTH = 330;
/** Narrow enough that a running booking shows the clock. */
const MINI_WIDTH = 76;
const DAYS = 4;
/** Space kept between labels sharing a row. */
const LABEL_GAP = 10;

const today = dayKeyOf();
const customerStore = useCustomerStore();
// A real customer color for the stripe, so the samples read like the chart.
const sampleCustomer = customerStore.customers.find((customer) => customer.color);

function sample(
  overrides: { start?: string; days?: number; op?: number | null } & Partial<ScheduleEntryJob>,
): SampleEntry {
  const { start = addDays(today, 1), days = DAYS, op = 20, ...job } = overrides;
  return {
    start,
    days,
    op,
    operation: '',
    job: {
      _id: 'legend',
      jobNumber: 123,
      customerId: sampleCustomer?._id ?? '',
      customerName: sampleCustomer?.name ?? 'Customer',
      partId: null,
      partNumber: 'PART-100',
      partDescription: '',
      partImg: '',
      qty: 1,
      dueDate: addDays(today, 30),
      status: 'open',
      priority: 'normal',
      ...job,
    },
  };
}

const mainEntry = sample({ start: addDays(today, -1), priority: 'rush' });

const topCallouts: Array<{ key: CalloutKey; label: string }> = [
  { key: 'rush', label: 'Rush' },
  { key: 'job', label: 'Job #' },
  { key: 'op', label: 'Op' },
  { key: 'customer', label: 'Customer' },
  { key: 'resize', label: 'Drag to change length' },
];
const bottomCallouts: Array<{ key: CalloutKey; label: string }> = [
  { key: 'part', label: 'Part' },
  { key: 'border', label: 'Due-date border' },
  { key: 'days', label: 'Days left (running today)' },
];
const topKeys = new Set<CalloutKey>(topCallouts.map((callout) => callout.key));
const bottomKeys = new Set<CalloutKey>(bottomCallouts.map((callout) => callout.key));

const lastDay = addDays(today, DAYS);
const borderSamples = [
  { label: 'On time', entry: sample({}) },
  {
    label: `Within ${SCHEDULE_TIGHT_SLACK_DAYS} days of due`,
    entry: sample({ dueDate: addDays(lastDay, 1) }),
  },
  { label: 'After the due date', entry: sample({ dueDate: addDays(lastDay, -2) }) },
  { label: 'No due date', entry: sample({ dueDate: null }) },
];
const otherSamples = [
  { label: 'Not started: length in days', entry: sample({}) },
  { label: 'Narrow and running: days left', entry: sample({ start: addDays(today, -1) }) },
  { label: 'Faded: machining done', entry: sample({ status: 'machining_complete' }) },
];

const active = ref<CalloutKey | null>(null);

function focusCallout(key: CalloutKey) {
  active.value = key;
  void measureAll();
}

function labelClass(key: CalloutKey) {
  return [
    'schedule-key__label',
    {
      'schedule-key__label--active': active.value === key,
      'schedule-key__label--dim': active.value != null && active.value !== key,
    },
  ];
}

/* ---------- Leader lines ---------- */

const figure = ref<HTMLElement | null>(null);
const tile = ref<HTMLElement | null>(null);
const labels = new Map<CalloutKey, HTMLElement>();
function setLabel(key: CalloutKey, el: unknown) {
  if (el instanceof HTMLElement) labels.set(key, el);
}

const size = ref({ width: 0, height: 0 });
const labelLeft = ref<Partial<Record<CalloutKey, number>>>({});
const boxes = ref<Partial<Record<CalloutKey, Box>>>({});
const labelBoxes = ref<Partial<Record<CalloutKey, Box>>>({});

/** Where each callout points inside the sample booking. */
function targetBox(
  key: CalloutKey,
  tileEl: HTMLElement,
  measure: (el: Element | Range) => Box,
): Box | null {
  const tileBox = measure(tileEl.querySelector('.schedule-tile') ?? tileEl);
  // Text lines stretch across the tile, so point at the text itself.
  const find = (selector: string) => {
    const el = tileEl.querySelector(selector);
    if (!el) return null;
    const range = document.createRange();
    range.selectNodeContents(el);
    const text = measure(range);
    // Icons have no text to measure.
    return text.width > 0 ? text : measure(el);
  };
  switch (key) {
    case 'stripe':
      return { x: tileBox.x, y: tileBox.y, width: 7, height: tileBox.height };
    case 'rush':
      return find('.schedule-tile__rush');
    case 'job':
      return find('.schedule-tile__job');
    case 'op':
      return find('.schedule-tile__op');
    case 'customer':
      return find('.schedule-tile__customer');
    case 'part':
      return find('.schedule-tile__part');
    case 'days':
      return find('.schedule-tile__days');
    case 'resize':
      return find('.schedule-tile__resize');
    case 'border':
      // The border runs all the way round, so the whole tile lights up.
      return tileBox;
    case 'clipped':
      return { x: tileBox.x + tileBox.width - 3, y: tileBox.y, width: 3, height: tileBox.height };
  }
}

function measurer() {
  const figureEl = figure.value as HTMLElement;
  const origin = figureEl.getBoundingClientRect();
  // The menu opens with a scale transition: measure in the element's own pixels.
  const scaleX = figureEl.offsetWidth ? origin.width / figureEl.offsetWidth : 1;
  const scaleY = figureEl.offsetHeight ? origin.height / figureEl.offsetHeight : 1;
  return (el: Element | Range): Box => {
    const rect = el.getBoundingClientRect();
    return {
      x: (rect.left - origin.left) / scaleX,
      y: (rect.top - origin.top) / scaleY,
      width: rect.width / scaleX,
      height: rect.height / scaleY,
    };
  };
}

/** Puts each row label over its target, then nudges neighbors apart so none overlap. */
function placeRow(keys: Set<CalloutKey>, nextBoxes: Partial<Record<CalloutKey, Box>>) {
  const width = figure.value?.offsetWidth ?? 0;
  const placed = [...keys]
    .map((key) => {
      const box = nextBoxes[key];
      const labelWidth = labels.get(key)?.offsetWidth ?? 0;
      const center = box ? box.x + box.width / 2 : 0;
      return { key, labelWidth, left: center - labelWidth / 2 };
    })
    .sort((a, b) => a.left - b.left);
  let edge = 0;
  for (const item of placed) {
    item.left = Math.max(item.left, edge);
    edge = item.left + item.labelWidth + LABEL_GAP;
  }
  // Pull back from the right edge if the row ran over.
  let limit = width;
  for (const item of [...placed].reverse()) {
    item.left = Math.min(item.left, limit - item.labelWidth);
    limit = item.left - LABEL_GAP;
  }
  for (const item of placed) labelLeft.value[item.key] = item.left;
}

async function measureAll() {
  const figureEl = figure.value;
  const tileEl = tile.value;
  if (!figureEl || !tileEl) return;
  let measure = measurer();
  const nextBoxes: Partial<Record<CalloutKey, Box>> = {};
  for (const key of labels.keys()) {
    const box = targetBox(key, tileEl, measure);
    if (box) nextBoxes[key] = box;
  }
  placeRow(topKeys, nextBoxes);
  placeRow(bottomKeys, nextBoxes);
  await nextTick();
  measure = measurer();
  const nextLabels: Partial<Record<CalloutKey, Box>> = {};
  for (const [key, labelEl] of labels) nextLabels[key] = measure(labelEl);
  size.value = { width: figureEl.offsetWidth, height: figureEl.offsetHeight };
  boxes.value = nextBoxes;
  labelBoxes.value = nextLabels;
}

interface Leader {
  key: CalloutKey;
  box: Box;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

const lines = computed(() =>
  (Object.keys(boxes.value) as CalloutKey[]).flatMap((key): Leader[] => {
    const box = boxes.value[key];
    const label = labelBoxes.value[key];
    if (!box || !label) return [];
    if (key === 'stripe') {
      const y = box.y + box.height / 2;
      return [{ key, box, x1: label.x + label.width, y1: y, x2: box.x + 2, y2: y }];
    }
    if (key === 'clipped') {
      const y = box.y + box.height / 2;
      return [{ key, box, x1: label.x, y1: y, x2: box.x + box.width, y2: y }];
    }
    const fromTop = topKeys.has(key);
    const x2 = box.x + box.width / 2;
    return [
      {
        key,
        box,
        x1: Math.min(Math.max(x2, label.x + 4), label.x + label.width - 4),
        y1: fromTop ? label.y + label.height : label.y,
        x2,
        y2: fromTop ? box.y : box.y + box.height,
      },
    ];
  }),
);

let resizeObserver: ResizeObserver | null = null;
let frame = 0;
let settleTimer = 0;
/** Longer than the menu's open transition. */
const SETTLE_MS = 350;
onMounted(async () => {
  await nextTick();
  await measureAll();
  // Measure again once fonts and the open transition settle.
  frame = requestAnimationFrame(() => {
    frame = requestAnimationFrame(() => void measureAll());
  });
  settleTimer = window.setTimeout(() => void measureAll(), SETTLE_MS);
  if (figure.value) {
    resizeObserver = new ResizeObserver(() => void measureAll());
    resizeObserver.observe(figure.value);
  }
});
onBeforeUnmount(() => {
  cancelAnimationFrame(frame);
  clearTimeout(settleTimer);
  resizeObserver?.disconnect();
});
</script>

<style scoped>
.schedule-key__title {
  font-size: 1rem;
  padding-bottom: 0;
}

.schedule-key__figure {
  position: relative;
  margin-top: 6px;
}

.schedule-key__row {
  position: relative;
  height: 20px;
  font-size: 0.8125rem;
}

.schedule-key__row .schedule-key__label {
  position: absolute;
  top: 0;
  white-space: nowrap;
}

.schedule-key__middle {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  gap: 14px;
  margin: 18px 0;
  font-size: 0.8125rem;
}

.schedule-key__label {
  z-index: 1;
  padding: 1px 4px;
  border-radius: 4px;
  cursor: default;
  transition:
    opacity 120ms ease,
    background-color 120ms ease;
}

.schedule-key__label--side {
  position: relative;
  justify-self: start;
  line-height: 1.25;
}

.schedule-key__label--left {
  justify-self: end;
  width: min-content;
  text-align: right;
}

.schedule-key__label--active {
  background: rgba(var(--v-theme-primary), 0.14);
  color: rgb(var(--v-theme-primary));
}

.schedule-key__label--dim {
  opacity: 0.45;
}

.schedule-key__tile {
  width: 330px;
  height: 44px;
}

.schedule-key__lines {
  position: absolute;
  inset: 0;
  overflow: visible;
  pointer-events: none;
}

.schedule-key__line {
  stroke: rgba(var(--v-theme-on-surface), 0.4);
  stroke-width: 1;
}

.schedule-key__line--active {
  stroke: rgb(var(--v-theme-primary));
  stroke-width: 1.5;
}

.schedule-key__dot {
  fill: rgba(var(--v-theme-on-surface), 0.55);
}

.schedule-key__dot--active {
  fill: rgb(var(--v-theme-primary));
}

.schedule-key__highlight {
  fill: rgba(var(--v-theme-primary), 0.12);
  stroke: rgb(var(--v-theme-primary));
  stroke-width: 1.5;
}

.schedule-key__heading {
  margin: 14px 0 6px;
  font-size: 0.75rem;
  font-weight: 600;
  color: rgba(var(--v-theme-on-surface), 0.7);
}

.schedule-key__grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 10px 8px;
}

.schedule-key__sample {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  font-size: 0.75rem;
  line-height: 1.25;
  text-align: center;
}

.schedule-key__mini {
  width: 76px;
  height: 44px;
}

.schedule-key__mini--icon {
  display: flex;
  align-items: center;
  justify-content: center;
}

/* The samples only illustrate: no grab cursor, no hover card. */
.schedule-key__tile :deep(.schedule-tile),
.schedule-key__mini :deep(.schedule-tile) {
  cursor: default;
  pointer-events: none;
}
</style>
