<template>
  <SettingsParty
    :actions="{
      add: store.add,
      update: store.update,
      updateLogo: store.updateVendorLogo,
      removeLogo: store.removeVendorLogo,
    }"
    entity-type="vendor"
    :items="store.vendors"
    noun="Vendor"
  >
    <template #after-homepage="{ item }">
      <v-combobox v-model="item.coatings" chips label="Tool Coatings" multiple>
        <template #selection="{ item: coating }"> <v-chip>{{ coating }}</v-chip> </template>
      </v-combobox>
    </template>
  </SettingsParty>
</template>

<script setup lang="ts">
import SettingsParty from '@/components/settings/SettingsParty.vue';
import { useVendorStore } from '@/stores/vendor_store';

const store = useVendorStore();
</script>
