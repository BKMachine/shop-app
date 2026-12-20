<template>
  <SettingsParty
    :actions="{
      add: store.add,
      update: store.update,
      updateLogo: store.updateCustomerLogo,
      removeLogo: store.removeCustomerLogo,
    }"
    entity-type="customer"
    :items="store.customers"
    noun="Customer"
    :tiles="tiles"
    white
  >
    <template #before-homepage="{ item }">
      <ColorSetting
        clearable
        dark-preview
        :default-color="DEFAULT_CUSTOMER_COLOR"
        description="Tiles for this customer's jobs on the schedule use this colour. Dark mode lightens colours too dark to see."
        :model-value="item.color ?? ''"
        title="Schedule Colour"
        @update:model-value="item.color = $event"
      />
    </template>
  </SettingsParty>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import ColorSetting from '@/components/settings/ColorSetting.vue';
import SettingsParty from '@/components/settings/SettingsParty.vue';
import { customerColor, DEFAULT_CUSTOMER_COLOR } from '@/lib/schedule';
import { useCustomerStore } from '@/stores/customer_store';

const store = useCustomerStore();

/** Customers whose tiles carry their colour, the default when none is set. */
const tiles = computed(() =>
  store.customers.map((customer) => ({
    ...customer,
    color: customerColor(customer.color),
  })),
);
</script>
