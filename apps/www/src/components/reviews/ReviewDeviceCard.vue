<template>
  <v-card class="device-review" rounded="lg" variant="outlined">
    <v-icon class="device-review__icon" :icon="icon" size="32" />
    <div class="device-review__summary">
      <div class="device-review__name">{{ item.data.displayName }}</div>
      <div class="device-review__meta">
        Registered {{ registered }}
        <template v-if="item.data.ip"> · {{ item.data.ip }}</template>
      </div>
      <div v-if="item.data.userAgent" class="device-review__meta" :title="item.data.userAgent">
        {{ browser }}
      </div>
      <div class="device-review__meta">Until approved it can look around but can't save.</div>
    </div>
    <div class="device-review__actions">
      <v-text-field
        v-model="name"
        class="device-review__rename"
        density="compact"
        hide-details="auto"
        label="Approve as"
        maxlength="60"
        :rules="[(value: string) => Boolean(value.trim()) || 'Give it a name']"
        variant="outlined"
        @keydown.enter="approve"
      />
      <v-btn
        color="success"
        :disabled="!name.trim()"
        :loading="busy === 'approve'"
        variant="elevated"
        @click="approve"
      >
        Approve
      </v-btn>
      <v-btn color="error" :loading="busy === 'block'" variant="outlined" @click="block">
        Block
      </v-btn>
    </div>
  </v-card>
</template>

<script setup lang="ts">
import { DateTime } from 'luxon';
import { computed, ref } from 'vue';
import api from '@/plugins/axios';
import { toastError, toastSuccess } from '@/plugins/vue-toast-notification';

const props = defineProps<{ item: DeviceReviewItem }>();
const emit = defineEmits<{ closed: [item: ReviewItem] }>();

const busy = ref<'approve' | 'block' | null>(null);
/** The name it is approved under: its own, unless the admin gives it a clearer one. */
const name = ref(props.item.data.displayName);

const registered = computed(() => DateTime.fromISO(props.item.createdAt).toRelative() ?? '');

const icon = computed(() => {
  const agent = props.item.data.userAgent ?? '';
  if (props.item.data.deviceType === 'android') return 'mdi-cellphone';
  if (/Android/.test(agent)) return 'mdi-tablet';
  return 'mdi-monitor';
});

/** The browser and system, from the user agent, in a few words. */
const browser = computed(() => {
  const agent = props.item.data.userAgent ?? '';
  const name =
    [/Firefox\/\d+/, /Edg\/\d+/, /Chrome\/\d+/, /Safari\/\d+/]
      .map((pattern) => agent.match(pattern)?.[0])
      .find(Boolean)
      ?.replace('Edg/', 'Edge/') ?? '';
  const system = agent.match(/\(([^;)]+)/)?.[1] ?? '';
  return [name.replace('/', ' '), system].filter(Boolean).join(' on ') || agent;
});

async function answer(kind: 'approve' | 'block') {
  busy.value = kind;
  try {
    const displayName = name.value.trim();
    const update: DeviceSettingsUpdate =
      kind === 'approve' ? { approved: true, displayName } : { blocked: true };
    await api.patch(`/devices/${props.item.data.deviceId}`, update);
    toastSuccess(
      kind === 'approve' ? `${displayName} approved` : `${props.item.data.displayName} blocked`,
    );
    emit('closed', props.item);
  } catch (error) {
    console.error('Error answering device review:', error);
    toastError(`Could not ${kind} ${props.item.data.displayName}.`);
  } finally {
    busy.value = null;
  }
}

function approve() {
  if (!name.value.trim() || busy.value) return;
  void answer('approve');
}

function block() {
  void answer('block');
}
</script>

<style scoped>
.device-review {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 16px;
  padding: 12px 16px;
}

.device-review__icon {
  color: rgb(var(--v-theme-warning));
}

.device-review__summary {
  flex: 1 1 240px;
  min-width: 0;
}

.device-review__name {
  font-weight: 600;
}

.device-review__rename {
  flex: 1 1 220px;
  max-width: 280px;
}

.device-review__meta {
  font-size: 0.8125rem;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}

.device-review__actions {
  display: flex;
  flex: 1 1 420px;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
}
</style>
