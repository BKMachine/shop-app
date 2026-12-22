<template>
  <!-- The buttons don't fit a phone, where the picked one could sit off the edge. -->
  <v-select
    v-if="xs"
    v-model="model"
    aria-label="Date range"
    class="report-range"
    density="compact"
    hide-details
    :items="options"
    prepend-inner-icon="mdi-calendar-range"
    variant="outlined"
  />
  <v-btn-toggle
    v-else
    v-model="model"
    color="primary"
    density="compact"
    mandatory
    rounded="lg"
    variant="outlined"
  >
    <v-btn v-for="option in options" :key="option.value" size="small" :value="option.value">
      {{ option.title }}
    </v-btn>
  </v-btn-toggle>
</template>

<script setup lang="ts" generic="T extends string">
import { useDisplay } from 'vuetify';

defineProps<{ options: { title: string; value: T }[] }>();
const model = defineModel<T>({ required: true });

const { xs } = useDisplay();
</script>

<style scoped>
.report-range {
  flex: 1 1 200px;
}
</style>
