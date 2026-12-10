<template>
  <v-tooltip location="bottom" open-delay="150">
    <template #activator="{ props: tooltipProps }">
      <span
        v-bind="tooltipProps"
        :class="['parts-today', { 'parts-today--derived': parts.derived }]"
      >
        {{ parts.count }}
      </span>
    </template>
    <div>Parts today: {{ parts.count }}</div>
    <template v-if="parts.derived">
      <div class="parts-today-note">Worked out from the machine’s lights</div>
      <div v-if="parts.unconfirmed" class="parts-today-note">
        {{ parts.unconfirmed }} more not counted, may be setup
      </div>
    </template>
  </v-tooltip>
</template>

<script setup lang="ts">
defineProps<{
  parts: PartsToday;
}>();
</script>

<style scoped>
/* Always room for 4 digits, so the job beside it doesn't move as the count grows. */
.parts-today {
  flex-shrink: 0;
  margin-left: auto;
  min-width: 4ch;
  cursor: help;
  font-size: 14px;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  line-height: 1.2;
  text-align: right;
}

/* Same marking as a last cycle worked out from the runs. */
.parts-today--derived {
  text-decoration: underline dashed #7fd1ff;
  text-underline-offset: 2px;
}

.parts-today-note {
  opacity: 0.8;
}
</style>
