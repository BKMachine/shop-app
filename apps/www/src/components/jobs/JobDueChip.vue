<template>
  <!-- A due date chip. Once a due date is long past on a job that's still open, it's almost
  always a date nobody updated, so it turns grey with an icon instead of shouting red. -->
  <v-chip
    :color="showsStale ? 'on-surface' : dueDateColor(dueDate)"
    :prepend-icon="showsStale ? 'mdi-calendar-clock-outline' : undefined"
    :title="title"
    variant="tonal"
  >
    <slot>{{ label }}</slot>
  </v-chip>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { dueDateColor, formatRelativeDate, isStaleDueDate, STALE_DUE_DAYS } from '@/lib/job_dates';

const props = defineProps<{
  dueDate: string | Date | null | undefined;
  /** Closed jobs aren't asked to update their due date. */
  closed?: boolean;
  /** Short stale text ("109d ago") so the chip and its icon fit a narrow card. */
  compact?: boolean;
}>();

const showsStale = computed(() => !props.closed && isStaleDueDate(props.dueDate));

const label = computed(() => {
  const text = formatRelativeDate(props.dueDate);
  if (!props.compact || !showsStale.value) return text;
  return text.replace(/ days? ago$/, 'd ago');
});

const title = computed(() =>
  showsStale.value
    ? `Due ${formatRelativeDate(props.dueDate)}. More than ${STALE_DUE_DAYS} days past, so the date is probably out of date: update the due date or shipment schedule, or close the job.`
    : undefined,
);
</script>
