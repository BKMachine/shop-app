<template>
  <SettingsParty
    :actions="{
      add: store.add,
      update: store.update,
      updateLogo: store.updateSupplierLogo,
      removeLogo: store.removeSupplierLogo,
    }"
    entity-type="supplier"
    :items="store.suppliers"
    noun="Supplier"
  />
</template>

<script setup lang="ts">
import SettingsParty from '@/components/settings/SettingsParty.vue';
import { useSupplierStore } from '@/stores/supplier_store';

const store = useSupplierStore();
</script>
