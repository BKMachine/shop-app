<template>
  <v-container class="py-6">
    <v-tabs v-model="tab" class="reports__tabs" color="primary" density="compact">
      <v-tab prepend-icon="mdi-chart-box-outline" value="production">Production</v-tab>
      <v-tab prepend-icon="mdi-tools" value="tooling">Tooling</v-tab>
    </v-tabs>

    <PartsRanGraph v-if="tab === 'production'" />
    <div v-else class="reports__tooling">
      <ToolUseGraph />
      <ToolReorderList />
    </div>
  </v-container>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import PartsRanGraph from '@/components/reports/PartsRanGraph.vue';
import ToolReorderList from '@/components/reports/ToolReorderList.vue';
import ToolUseGraph from '@/components/reports/ToolUseGraph.vue';

type Tab = 'production' | 'tooling';

const route = useRoute();
const router = useRouter();

/** Kept in the address, so a reload or a link opens the same tab. */
const tab = computed<Tab>({
  get: () => (route.query.tab === 'tooling' ? 'tooling' : 'production'),
  set: (value) => {
    router.replace({ query: { ...route.query, tab: value === 'production' ? undefined : value } });
  },
});
</script>

<style scoped>
.reports__tabs {
  margin-bottom: 16px;
}

.reports__tooling {
  display: grid;
  gap: 16px;
}
</style>
