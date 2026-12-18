<template>
  <div class="rate-key">
    <div class="rate-key__title">Shop rate ($/hr)</div>
    <ul class="rate-key__list">
      <li v-for="band in bands" :key="band.tone">
        <span class="rate-key__dot" :style="{ background: `rgb(var(--v-theme-${band.tone}))` }" />
        {{ band.label }}
      </li>
      <li>
        <v-icon icon="mdi-alert-circle-outline" size="14" />
        Priced, but missing cost inputs
      </li>
      <li><span class="rate-key__dash">—</span> No price</li>
      <li>
        <v-icon icon="mdi-layers-triple-outline" size="14" />
        Assembly
      </li>
      <li>
        <v-icon icon="mdi-subdirectory-arrow-right" size="14" />
        Subcomponent
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import { RATE_THRESHOLDS, RATE_TONES } from '@/plugins/rates_theme';

const bands = RATE_TONES.map((tone, index) => {
  const low = RATE_THRESHOLDS[index - 1];
  const high = RATE_THRESHOLDS[index];
  let label = '';
  if (low == null) label = `Under $${high}`;
  else if (high == null) label = `$${low} and up`;
  else label = `$${low} to $${high - 1}`;
  return { tone, label };
});
</script>

<style scoped>
.rate-key {
  font-size: 0.8125rem;
}

.rate-key__title {
  margin-bottom: 6px;
  font-weight: 600;
}

.rate-key__list {
  display: grid;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.rate-key__list li {
  display: flex;
  align-items: center;
  gap: 8px;
}

.rate-key__dot {
  flex: none;
  width: 10px;
  height: 10px;
  margin: 0 2px;
  border-radius: 50%;
  /* Keeps the pale dark-theme colors visible on the light tooltip. */
  box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.25);
}

.rate-key__dash {
  width: 14px;
  text-align: center;
}
</style>
