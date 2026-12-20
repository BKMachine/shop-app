<template>
  <SettingsParty
    :actions="{
      add: store.add,
      update: store.update,
      updateLogo: store.updateShipperLogo,
      removeLogo: store.removeShipperLogo,
    }"
    entity-type="shipper"
    :items="store.shippers"
    noun="Shipper"
  />
</template>

<script setup lang="ts">
import SettingsParty from '@/components/settings/SettingsParty.vue';
import { useShipperStore } from '@/stores/shipper_store';

const store = useShipperStore();
</script>
