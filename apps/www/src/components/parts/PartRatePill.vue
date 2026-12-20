<template>
  <span
    :class="['rate-pill', `rate-pill--${state}`, { 'rate-pill--large': large }]"
    :style="tone ? { '--rate-pill-color': `var(--v-theme-${tone})` } : undefined"
    :title="title"
  >
    <span v-if="state === 'rate'" class="rate-pill__dot" />
    <v-icon
      v-else-if="state === 'incomplete'"
      icon="mdi-alert-circle-outline"
      :size="large ? 18 : 15"
    />
    <span class="rate-pill__value">{{ text }}</span>
    <v-icon
      v-if="structure"
      class="rate-pill__structure"
      :icon="
        structure === 'assembly' ? 'mdi-layers-triple-outline' : 'mdi-subdirectory-arrow-right'
      "
      :size="large ? 16 : 13"
    />
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { getToneForRate } from '@/plugins/rates_theme';

const props = defineProps<{
  /** Shop rate in $/hr; only shown when state is 'rate'. */
  rate?: number | null;
  /** rate: a known rate. incomplete: priced but missing cost inputs. none: no price. */
  state: 'rate' | 'incomplete' | 'none';
  structure?: 'assembly' | 'subcomponent' | null;
  /** Part page header size, with cents and /hr. */
  large?: boolean;
  title?: string;
}>();

const tone = computed(() => (props.state === 'rate' ? getToneForRate(props.rate ?? 0) : null));

const text = computed(() => {
  if (props.state !== 'rate') return '—';
  const rate = props.rate ?? 0;
  return props.large ? `$${rate.toFixed(2)}/hr` : `$${Math.round(rate)}`;
});
</script>

<style scoped>
.rate-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 24px;
  padding: 0 8px 0 7px;
  border-radius: 12px;
  font-size: 0.75rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  line-height: 1;
  white-space: nowrap;
  color: rgb(var(--v-theme-on-surface));
}

/* One width down a list column, so the pills line up whatever they hold. */
.rate-pill:not(.rate-pill--large) {
  box-sizing: border-box;
  justify-content: center;
  width: 74px;
}

.rate-pill--large {
  gap: 7px;
  height: 30px;
  padding: 0 12px 0 10px;
  border-radius: 15px;
  font-size: 0.9375rem;
}

.rate-pill--rate {
  background: rgba(var(--rate-pill-color), 0.16);
}

.rate-pill__dot {
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: rgb(var(--rate-pill-color));
}

.rate-pill--large .rate-pill__dot {
  width: 10px;
  height: 10px;
}

.rate-pill--incomplete {
  background: rgba(var(--v-theme-on-surface), 0.08);
  color: rgba(var(--v-theme-on-surface), 0.7);
}

.rate-pill--none {
  color: rgba(var(--v-theme-on-surface), 0.55);
}

.rate-pill__structure {
  opacity: 0.7;
}
</style>
