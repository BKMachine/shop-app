<template>
  <v-container class="py-6">
    <PartsMadeGraph v-if="isAdmin" />
  </v-container>
</template>

<script setup lang="ts">
import PartsMadeGraph from '@/components/PartsMadeGraph.vue';
import { isAdmin } from '@/state/device';
</script>
