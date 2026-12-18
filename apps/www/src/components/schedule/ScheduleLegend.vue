<template>
  <v-card class="schedule-legend-card" max-width="400">
    <v-card-title class="schedule-legend-card__title">What the colors mean</v-card-title>
    <v-card-text class="schedule-legend-card__body">
      <p class="schedule-legend-card__heading">Border: does it finish by the due date?</p>
      <ul class="schedule-legend-card__list">
        <li v-for="sample in borderSamples" :key="sample.label">
          <span class="schedule-legend-card__tile">
            <ScheduleTile :entry="sample.entry" :today="today" :width="TILE_WIDTH" />
          </span>
          {{ sample.label }}
        </li>
      </ul>

      <p class="schedule-legend-card__heading">On a booking</p>
      <ul class="schedule-legend-card__list">
        <li v-for="sample in bookingSamples" :key="sample.label">
          <span class="schedule-legend-card__tile">
            <ScheduleTile
              :clipped-end="sample.clippedEnd"
              :entry="sample.entry"
              :today="today"
              :width="sample.width ?? TILE_WIDTH"
            />
          </span>
          {{ sample.label }}
        </li>
      </ul>

      <p class="schedule-legend-card__heading">Next to a machine</p>
      <ul class="schedule-legend-card__list">
        <li>
          <span class="schedule-legend-card__icon">
            <v-icon color="warning" icon="mdi-calendar-alert" size="18" />
          </span>
          Running a different job than the schedule has on it today
        </li>
      </ul>
    </v-card-text>
  </v-card>
</template>

<script setup lang="ts">
import { addDays, dayKeyOf, SCHEDULE_TIGHT_SLACK_DAYS } from '@repo/utilities/schedule';
import ScheduleTile from '@/components/schedule/ScheduleTile.vue';
import { useCustomerStore } from '@/stores/customer_store';

type SampleEntry = Pick<ScheduleEntry, 'start' | 'days' | 'job' | 'op' | 'operation'>;

/** Wide enough for the op chip and the days line, short of the part-number layout. */
const TILE_WIDTH = 96;
const DAYS = 4;

const today = dayKeyOf();
const customerStore = useCustomerStore();
// A real customer color for the stripe, so the sample reads like the chart.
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
      customerName: sampleCustomer?.name ?? '',
      partId: null,
      partNumber: '',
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

const lastDay = addDays(today, DAYS);
const borderSamples = [
  { label: 'On time', entry: sample({}) },
  {
    label: `Finishes within ${SCHEDULE_TIGHT_SLACK_DAYS} days of the due date`,
    entry: sample({ dueDate: addDays(lastDay, 1) }),
  },
  { label: 'Finishes after the due date', entry: sample({ dueDate: addDays(lastDay, -2) }) },
  { label: 'The job has no due date', entry: sample({ dueDate: null }) },
];

const bookingSamples: Array<{
  label: string;
  entry: SampleEntry;
  clippedEnd?: boolean;
  width?: number;
}> = [
  { label: 'Left stripe: the customer’s color. Small number: the op', entry: sample({}) },
  { label: 'Booking length in working days', entry: sample({}) },
  {
    label: 'Running today: days left (narrow bookings show a clock)',
    entry: sample({ start: addDays(today, -1) }),
  },
  { label: 'Faded: machining complete or closed', entry: sample({ status: 'machining_complete' }) },
  {
    label: 'Dashed end: carries on past the dates shown',
    entry: sample({}),
    clippedEnd: true,
  },
  { label: 'Rush job', entry: sample({ priority: 'rush' }) },
];
</script>

<style scoped>
.schedule-legend-card__title {
  font-size: 1rem;
  padding-bottom: 0;
}

.schedule-legend-card__heading {
  margin: 10px 0 4px;
  font-size: 0.75rem;
  font-weight: 600;
  color: rgba(var(--v-theme-on-surface), 0.7);
}

.schedule-legend-card__list {
  display: grid;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: 0.875rem;
}

.schedule-legend-card__list li {
  display: flex;
  align-items: center;
  gap: 10px;
}

.schedule-legend-card__tile {
  flex: none;
  width: 96px;
  height: 44px;
}

/* The samples only illustrate: no grab cursor, no hover card. */
.schedule-legend-card__tile :deep(.schedule-tile) {
  cursor: default;
  pointer-events: none;
}

.schedule-legend-card__icon {
  display: inline-flex;
  flex: none;
  justify-content: center;
  width: 96px;
}
</style>
