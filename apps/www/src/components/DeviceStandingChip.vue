<template>
  <template v-if="standing">
    <!-- Not registered: the chip is how a device registers, without having to fail a save first. -->
    <v-chip
      v-if="standing === 'not_registered'"
      class="device-standing"
      :color="look.color"
      label
      :prepend-icon="look.icon"
      size="small"
      :title="look.explain"
      variant="tonal"
      @click="register"
    >
      <span class="device-standing__text">{{ look.label }}</span>
    </v-chip>

    <v-menu v-else location="bottom end" max-width="340">
      <template #activator="{ props: menuProps }">
        <v-chip
          v-bind="menuProps"
          class="device-standing"
          :color="look.color"
          label
          :prepend-icon="look.icon"
          size="small"
          :title="look.explain"
          variant="tonal"
        >
          <span class="device-standing__text">{{ look.label }}</span>
        </v-chip>
      </template>
      <v-card>
        <v-card-title class="d-flex align-center ga-2 text-subtitle-1">
          <v-icon :color="look.color" :icon="look.icon" size="small" />
          {{ look.label }}
        </v-card-title>
        <v-card-text class="pt-0">
          <p>{{ look.explain }}</p>
          <p v-if="deviceName" class="text-medium-emphasis mt-2">This device: {{ deviceName }}</p>
        </v-card-text>
      </v-card>
    </v-menu>
  </template>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { type DeviceStanding, deviceStanding, effectiveDevice } from '@/state/device';
import { waitForDeviceRegistration } from '@/state/displayNameDialog';

type Look = { label: string; icon: string; color: string; explain: string };

const LOOKS: Record<DeviceStanding, Look> = {
  not_registered: {
    label: 'View only',
    icon: 'mdi-eye-outline',
    color: 'info',
    explain: 'This device isn’t registered, so it can look but not save. Click to register it.',
  },
  waiting: {
    label: 'Waiting for approval',
    icon: 'mdi-account-clock-outline',
    color: 'warning',
    explain:
      'An admin approves new devices. Until then this one can look around but can’t save anything. It changes by itself once approved.',
  },
  view_only: {
    label: 'View only',
    icon: 'mdi-eye-outline',
    color: 'info',
    explain:
      'An admin set this device to view only: it can look and print, but not change anything. Ask an admin if it should edit.',
  },
  blocked: {
    label: 'Blocked',
    icon: 'mdi-cancel',
    color: 'error',
    explain: 'An admin blocked this device: it can’t save anything. Ask an admin to unblock it.',
  },
};

const standing = deviceStanding;
const look = computed(() => LOOKS[standing.value ?? 'not_registered']);
const deviceName = computed(() => effectiveDevice.value?.displayName ?? '');

function register() {
  void waitForDeviceRegistration(
    'Name this device so an admin can recognise it. It can save once an admin approves it.',
  );
}
</script>

<style scoped>
/* On a phone the chip keeps only its icon; its title still says why. */
@media (max-width: 599px) {
  .device-standing__text {
    display: none;
  }
}
</style>
