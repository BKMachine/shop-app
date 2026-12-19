<template>
  <!-- A labeled, read-only chip. The old two-half pill looked like a toggle switch. -->
  <v-chip
    :aria-label="tooltip"
    class="material-status"
    :color="state.color"
    density="comfortable"
    :prepend-icon="state.icon"
    :ripple="false"
    :size="size"
    :title="tooltip"
    :variant="state.variant"
  >
    {{ state.text }}
  </v-chip>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { parseJobDateValue } from '@/lib/job_dates';

const props = withDefaults(
  defineProps<{
    ordered?: string | Date | null;
    onHand?: string | Date | null;
    /** Small in table rows; the job header matches its other chips. */
    size?: 'small' | 'default';
  }>(),
  { ordered: null, onHand: null, size: 'small' },
);

const orderedDate = computed(() => parseJobDateValue(props.ordered));
const onHandDate = computed(() => parseJobDateValue(props.onHand));

const state = computed(() => {
  if (onHandDate.value) {
    return { text: 'On hand', icon: 'mdi-check', color: 'success', variant: 'tonal' as const };
  }
  if (orderedDate.value) {
    return {
      text: 'Ordered',
      icon: 'mdi-truck-outline',
      color: 'info',
      variant: 'tonal' as const,
    };
  }
  return { text: 'Not ordered', icon: undefined, color: undefined, variant: 'outlined' as const };
});

function formatDate(date: Date) {
  return date.toLocaleDateString('en-US');
}

const tooltip = computed(() => {
  const ordered = orderedDate.value ? `ordered ${formatDate(orderedDate.value)}` : 'not ordered';
  const onHand = onHandDate.value ? `on hand ${formatDate(onHandDate.value)}` : 'not on hand';
  return `Material ${ordered}, ${onHand}`;
});
</script>

<style scoped>
/* Information only: no pointer or hover change, so it doesn't invite a click. */
.material-status {
  cursor: default;
  pointer-events: auto;
}

.material-status :deep(.v-chip__overlay) {
  display: none;
}

.material-status:not(.v-chip--variant-tonal) {
  color: rgba(var(--v-theme-on-surface), 0.6);
}
</style>
