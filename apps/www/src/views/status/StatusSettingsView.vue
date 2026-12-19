<template>
  <v-container class="status-settings">
    <v-card class="mb-4" rounded="lg">
      <v-card-title class="status-settings__header">
        <div>
          <div class="text-headline-small">Machine Settings</div>
          <div class="text-body-medium text-medium-emphasis">
            Add new machines or update existing machine definitions for the status board.
          </div>
        </div>

        <div class="status-settings__header-actions">
          <v-btn
            prepend-icon="mdi-arrow-left"
            variant="text"
            @click="router.push({ name: 'status' })"
          >
            Back to Status
          </v-btn>
          <v-btn color="primary" prepend-icon="mdi-plus" variant="flat" @click="startCreate">
            Add Machine
          </v-btn>
        </div>
      </v-card-title>
    </v-card>

    <v-alert v-if="!isAdmin" class="mb-4" type="info" variant="tonal">
      Only an admin device can add or change machines.
    </v-alert>

    <v-row class="status-settings__content-row">
      <v-col class="status-settings__column" cols="12" md="4">
        <v-card class="status-settings__machine-card" rounded="lg">
          <v-card-title>Machines</v-card-title>
          <v-card-text class="status-settings__machine-card-body">
            <v-list v-if="machines.length" class="status-settings__machine-list" lines="two">
              <v-list-item
                v-for="machine in machines"
                :key="machine.id"
                :active="machine.id === selectedMachineId"
                rounded="lg"
                @click="selectMachine(machine)"
              >
                <v-list-item-title>{{ machine.displayName || machine.name }}</v-list-item-title>
                <v-list-item-subtitle>
                  {{ machine.name }}
                  • {{ machine.brand }}
                  • {{ machine.type }}
                  <template v-if="machine.department"> • {{ machine.department }} </template>
                  • {{ machine.location }}
                </v-list-item-subtitle>
              </v-list-item>
            </v-list>

            <div v-else class="text-body-medium text-medium-emphasis">No machines found.</div>
          </v-card-text>
        </v-card>
      </v-col>

      <v-col cols="12" md="8">
        <v-card rounded="lg">
          <v-card-title> {{ selectedMachineId ? 'Edit Machine' : 'Add Machine' }} </v-card-title>
          <v-card-text>
            <v-form @submit.prevent="saveMachine">
              <v-row>
                <v-col cols="12" md="6">
                  <v-text-field v-model="form.name" label="Name" required variant="outlined" />
                </v-col>
                <v-col cols="12" md="6">
                  <v-text-field
                    v-model="form.displayName"
                    label="Display Name"
                    required
                    variant="outlined"
                  />
                </v-col>
                <v-col cols="12" md="6">
                  <v-text-field
                    v-model="form.serialNumber"
                    label="Serial Number"
                    required
                    variant="outlined"
                  />
                </v-col>
                <v-col cols="12" md="6">
                  <v-select
                    v-model="form.brand"
                    :items="brandOptions"
                    label="Brand"
                    required
                    variant="outlined"
                  />
                </v-col>
                <v-col cols="12" md="6">
                  <v-text-field v-model="form.model" label="Model" required variant="outlined" />
                </v-col>
                <v-col cols="12" md="4">
                  <v-select
                    v-model="form.type"
                    :items="typeOptions"
                    label="Type"
                    required
                    variant="outlined"
                  />
                </v-col>
                <v-col cols="12" md="4">
                  <v-select
                    v-model="form.source"
                    :items="sourceOptions"
                    label="Source"
                    required
                    variant="outlined"
                  />
                </v-col>
                <v-col cols="12" md="4">
                  <v-select
                    v-model="form.paths"
                    :items="pathOptions"
                    label="Paths"
                    required
                    variant="outlined"
                  />
                </v-col>
                <v-col cols="12" md="6">
                  <v-select
                    v-model="form.departmentId"
                    clearable
                    item-title="name"
                    item-value="_id"
                    :items="departmentOptions"
                    label="Department"
                    variant="outlined"
                  />
                </v-col>
                <v-col cols="12" md="6">
                  <v-text-field
                    v-model="form.location"
                    label="Location"
                    required
                    variant="outlined"
                  />
                </v-col>
              </v-row>

              <div class="status-settings__form-actions">
                <v-btn variant="text" @click="resetForm">Reset</v-btn>
                <v-btn
                  color="primary"
                  :disabled="!canSave"
                  :loading="savePending"
                  type="submit"
                  variant="flat"
                >
                  {{ selectedMachineId ? 'Save Changes' : 'Create Machine' }}
                </v-btn>
              </div>
            </v-form>
          </v-card-text>
        </v-card>
      </v-col>
    </v-row>
  </v-container>
</template>

<script setup lang="ts">
import { isAxiosError } from 'axios';
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { fetchDepartments } from '@/lib/machineDepartments';
import api from '@/plugins/axios';
import { toastError, toastSuccess } from '@/plugins/vue-toast-notification';
import { isAdmin } from '@/state/device';

type MachineForm = {
  name: string;
  displayName: string;
  serialNumber: string;
  brand: MachineBrand | null;
  model: string;
  source: MachineSource | null;
  type: MachineType | null;
  paths: '1' | '2';
  departmentId: string | null;
  location: string;
};

const brandOptions: MachineBrand[] = [
  'fanuc',
  'mori',
  'doosan',
  'mitsubishi',
  'haas',
  'mazak',
  'hanwha',
];
const sourceOptions: MachineSource[] = ['focas', 'arduino', 'mtconnect', 'serial'];
const typeOptions: MachineType[] = ['lathe', 'mill', 'swiss'];
const pathOptions: Array<'1' | '2'> = ['1', '2'];

const router = useRouter();
const machines = ref<MachineConfig[]>([]);
const selectedMachineId = ref<string | null>(null);
const savePending = ref(false);
const form = ref<MachineForm>(createEmptyForm());
const departmentOptions = ref<Department[]>([]);

const canSave = computed(() =>
  Boolean(
    isAdmin.value &&
      form.value.name.trim() &&
      form.value.displayName.trim() &&
      form.value.serialNumber.trim() &&
      form.value.brand &&
      form.value.model.trim() &&
      form.value.source &&
      form.value.type &&
      form.value.paths &&
      form.value.location.trim(),
  ),
);

onMounted(async () => {
  await fetchMachines();
});

async function fetchMachines() {
  try {
    const [{ data }, departments] = await Promise.all([
      api.get<MachineConfig[]>('/machines'),
      fetchDepartments(),
    ]);

    machines.value = [...data].sort((a, b) => a.name.localeCompare(b.name));
    departmentOptions.value = departments;

    if (selectedMachineId.value) {
      const selected = machines.value.find((machine) => machine.id === selectedMachineId.value);
      if (selected) {
        applyMachineToForm(selected);
      } else {
        resetForm();
      }
    }
  } catch (error) {
    console.error('Error fetching machines:', error);
    toastError('Unable to load machines.');
  }
}

function selectMachine(machine: MachineConfig) {
  selectedMachineId.value = machine.id;
  applyMachineToForm(machine);
}

function startCreate() {
  resetForm();
}

function resetForm() {
  selectedMachineId.value = null;
  form.value = createEmptyForm();
}

function applyMachineToForm(machine: MachineConfig) {
  form.value = {
    name: machine.name,
    displayName: machine.displayName || machine.name,
    serialNumber: machine.serialNumber,
    brand: machine.brand,
    model: machine.model,
    source: machine.source,
    type: machine.type,
    paths: machine.paths,
    departmentId: machine.departmentId ?? null,
    location: machine.location,
  };
}

async function saveMachine() {
  if (!canSave.value) {
    toastError('Fill out all machine fields before saving.');
    return;
  }

  savePending.value = true;

  try {
    const payload = {
      name: form.value.name.trim(),
      displayName: form.value.displayName.trim(),
      serialNumber: form.value.serialNumber.trim(),
      brand: form.value.brand,
      model: form.value.model.trim(),
      source: form.value.source,
      type: form.value.type,
      paths: form.value.paths,
      department: form.value.departmentId,
      location: form.value.location.trim(),
    };

    if (selectedMachineId.value) {
      await api.put(`/machines/${selectedMachineId.value}`, payload);
      toastSuccess('Machine updated successfully');
    } else {
      await api.post('/machines', payload);
      toastSuccess('Machine added successfully');
    }

    const targetLocation = payload.location;
    await fetchMachines();
    const matchingMachine = machines.value.find((machine) => machine.location === targetLocation);

    if (matchingMachine) {
      selectMachine(matchingMachine);
    } else {
      resetForm();
    }
  } catch (error) {
    console.error('Error saving machine:', error);
    // The server says what was wrong, such as a location another machine already has.
    const reason = isAxiosError(error) ? error.response?.data?.error : undefined;
    const failure = selectedMachineId.value ? 'Failed to update machine' : 'Failed to add machine';
    toastError(typeof reason === 'string' ? `${failure}: ${reason}` : failure);
  } finally {
    savePending.value = false;
  }
}

function createEmptyForm(): MachineForm {
  return {
    name: '',
    displayName: '',
    serialNumber: '',
    brand: null,
    model: '',
    source: null,
    type: null,
    paths: '1',
    departmentId: null,
    location: '',
  };
}
</script>

<style scoped>
.status-settings {
  padding-block: 16px 32px;
}

.status-settings__header {
  align-items: center;
  display: flex;
  gap: 16px;
  justify-content: space-between;
  white-space: normal;
}

.status-settings__header-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
}

.status-settings__content-row {
  align-items: stretch;
}

.status-settings__column {
  display: flex;
}

.status-settings__machine-card {
  display: flex;
  flex: 1;
  flex-direction: column;
  max-height: calc(100dvh - 170px);
}

.status-settings__machine-card-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}

.status-settings__machine-list {
  padding: 0;
}

.status-settings__form-actions {
  display: flex;
  gap: 12px;
  justify-content: flex-end;
}

@media (max-width: 960px) {
  .status-settings__column {
    display: block;
  }

  .status-settings__machine-card {
    max-height: none;
  }

  .status-settings__machine-card-body {
    overflow-y: visible;
  }

  .status-settings__header {
    align-items: flex-start;
    flex-direction: column;
  }

  .status-settings__form-actions {
    justify-content: stretch;
  }
}
</style>
