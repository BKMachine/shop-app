<template>
  <div class="scanner-barcode-settings">
    <p class="scanner-barcode-settings__copy">
      Choose which job page opens after scanning a job barcode on this device.
    </p>

    <v-radio-group
      v-model="jobScanDestination"
      class="scanner-barcode-settings__group"
      hide-details
    >
      <v-radio label="Job General tab page" value="general" />
      <v-radio label="Job Production tab page" value="production" />
      <v-radio label="Job Shipments tab page" value="shipments" />
    </v-radio-group>
  </div>
</template>

<script setup lang="ts">
import { useJobScanDestination } from '@/state/scannerSettings';

const jobScanDestination = useJobScanDestination;
</script>

<style scoped>
.scanner-barcode-settings__copy {
  margin: 0;
}

.scanner-barcode-settings__group {
  margin-top: 12px;
}
</style>
