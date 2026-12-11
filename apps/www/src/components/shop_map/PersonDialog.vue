<template>
  <v-dialog
    max-width="460"
    :model-value="modelValue"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <v-card rounded="lg">
      <v-card-title>{{ person?.id ? 'Edit person' : 'Add person' }}</v-card-title>
      <v-card-text>
        <v-text-field
          v-model="name"
          class="mb-2"
          label="Name"
          :rules="[(v: string) => Boolean(v.trim()) || 'Needs a name']"
          variant="outlined"
        />
        <v-select
          v-model="devices"
          chips
          class="mb-2"
          closable-chips
          hint="Phones and tags named in ESPresense"
          item-title="title"
          item-value="id"
          :items="deviceItems"
          label="Devices"
          multiple
          persistent-hint
          variant="outlined"
        />
        <v-select
          v-model="office"
          clearable
          hint='Shown as "in their office", or "at their desk" for a desk, when they&apos;re there'
          item-title="name"
          item-value="id"
          :items="nodes"
          label="Their office or desk"
          persistent-hint
          variant="outlined"
        />
      </v-card-text>
      <v-card-actions>
        <v-btn v-if="person?.id" color="error" :disabled="saving" @click="remove">Remove</v-btn>
        <v-spacer />
        <v-btn :disabled="saving" @click="emit('update:modelValue', false)">Cancel</v-btn>
        <v-btn
          color="primary"
          :disabled="!name.trim()"
          :loading="saving"
          variant="flat"
          @click="save"
        >
          Save
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';

const props = defineProps<{
  modelValue: boolean;
  /** The person to edit; null to add one. */
  person: PresencePerson | null;
  /** Named devices to choose from. */
  whereabouts: PresenceWhereabouts[];
  nodes: PresenceNode[];
  saveAction: (person: Omit<PresencePerson, 'id'> & { id?: string }) => Promise<void>;
  removeAction: (id: string) => Promise<void>;
}>();

const emit = defineEmits<{ 'update:modelValue': [boolean] }>();

const name = ref('');
const devices = ref<string[]>([]);
const office = ref<string | null>(null);
const saving = ref(false);

watch(
  () => props.modelValue,
  (open) => {
    if (!open) return;
    name.value = props.person?.name ?? '';
    devices.value = [...(props.person?.devices ?? [])];
    office.value = props.person?.office ?? null;
  },
  { immediate: true },
);

/** Every named device, plus any of theirs not heard since the status service started. */
const deviceItems = computed(() => {
  const items = props.whereabouts.map((w) => ({ id: w.id, title: w.name }));
  for (const id of props.person?.devices ?? []) {
    if (!items.some((item) => item.id === id)) items.push({ id, title: id });
  }
  return items;
});

async function save() {
  saving.value = true;
  try {
    await props.saveAction({
      id: props.person?.id,
      name: name.value.trim(),
      devices: devices.value,
      office: office.value,
    });
    emit('update:modelValue', false);
  } catch {
    // Stays open; the page says what went wrong.
  } finally {
    saving.value = false;
  }
}

async function remove() {
  if (!props.person?.id) return;
  saving.value = true;
  try {
    await props.removeAction(props.person.id);
    emit('update:modelValue', false);
  } catch {
    // Stays open; the page says what went wrong.
  } finally {
    saving.value = false;
  }
}
</script>
