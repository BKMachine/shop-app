<template>
  <v-row dense>
    <v-col cols="12" md="4">
      <CustomerSelect v-model="draft.customer" clearable label="Customer" :rules="[requiredRule]" />
    </v-col>
    <v-col cols="12" md="8">
      <PartSearchSelect
        v-model="draft.part"
        clearable
        :customer-id="draft.customer"
        disable-assemblies
        label="Part"
        :rules="[requiredRule]"
      />
    </v-col>
    <v-col class="job-form__fields-column" cols="12" md="8">
      <v-row class="job-form__fields" dense>
        <v-col cols="12" md="3">
          <v-text-field
            v-model="draft.qty"
            label="Qty"
            min="1"
            :rules="[requiredRule, qtyRule]"
            type="number"
            variant="outlined"
            @wheel="blurNumberFieldOnWheel"
          />
        </v-col>
        <v-col v-if="draft.status === 'machining_complete'" cols="12" md="3">
          <v-text-field
            v-model="draft.actualProductionQty"
            hint="Separate from the quantity shipped."
            label="Actual Production Qty"
            min="0"
            persistent-hint
            required
            :rules="[requiredRule, actualProductionQtyRule]"
            type="number"
            variant="outlined"
            @wheel="blurNumberFieldOnWheel"
          />
        </v-col>
        <v-col cols="12" md="3">
          <v-select
            v-model="draft.status"
            item-title="title"
            item-value="value"
            :items="statusOptions"
            label="Status"
            variant="outlined"
          />
        </v-col>
        <v-col cols="12" md="3">
          <v-select
            v-model="draft.priority"
            item-title="title"
            item-value="value"
            :items="priorityOptions"
            label="Priority"
            variant="outlined"
          />
        </v-col>
        <v-col cols="12" md="3">
          <v-text-field v-model="draft.customerPo" label="Customer PO" variant="outlined" />
        </v-col>
        <v-col cols="12" md="4">
          <v-text-field
            v-model="draft.dueDate"
            :disabled="isDueDateDisabled"
            :hint="resolvedDueDateHint"
            label="Due Date"
            persistent-hint
            type="date"
            variant="outlined"
          />
        </v-col>
        <v-col cols="12" md="4">
          <v-text-field
            v-model="draft.startedOn"
            :hint="formatRelativeDateHint(draft.startedOn)"
            label="Started On"
            persistent-hint
            type="date"
            variant="outlined"
          />
        </v-col>
        <v-col cols="12" md="4">
          <v-text-field
            v-model="draft.completedOn"
            :disabled="draft.status !== 'closed'"
            :hint="formatRelativeDateHint(draft.completedOn)"
            label="Completed On"
            persistent-hint
            type="date"
            variant="outlined"
          />
        </v-col>
        <v-col cols="12" lg="4" sm="6">
          <v-text-field
            clearable
            :hint="formatRelativeDateHint(draft.materialOrderedOn) || 'Not ordered yet'"
            label="Material Ordered"
            :model-value="draft.materialOrderedOn"
            persistent-hint
            type="date"
            variant="outlined"
            @update:model-value="setMaterialDate('materialOrderedOn', $event)"
          >
            <template v-if="!draft.materialOrderedOn" #append-inner>
              <v-btn
                size="small"
                variant="tonal"
                @click.stop="setMaterialDate('materialOrderedOn', currentDateInputValue())"
              >
                Today
              </v-btn>
            </template>
          </v-text-field>
        </v-col>
        <v-col cols="12" lg="4" sm="6">
          <v-text-field
            clearable
            :hint="formatRelativeDateHint(draft.materialOnHandOn) || 'Not on hand yet'"
            label="Material On Hand"
            :model-value="draft.materialOnHandOn"
            persistent-hint
            type="date"
            variant="outlined"
            @update:model-value="setMaterialDate('materialOnHandOn', $event)"
          >
            <template v-if="!draft.materialOnHandOn" #append-inner>
              <v-btn
                size="small"
                variant="tonal"
                @click.stop="setMaterialDate('materialOnHandOn', currentDateInputValue())"
              >
                Today
              </v-btn>
            </template>
          </v-text-field>
        </v-col>
      </v-row>
    </v-col>
    <v-col class="job-form__preview-column" cols="12" md="4">
      <div class="part-preview">
        <div class="part-preview__frame">
          <v-progress-circular v-if="loadingPart" color="primary" indeterminate size="32" />
          <img
            v-else-if="selectedPartImage"
            alt=""
            class="part-preview__image"
            :src="selectedPartImage"
          />
          <MissingImage v-else class="part-preview__image part-preview__fallback" />
        </div>
      </div>
    </v-col>
    <v-col cols="12">
      <v-textarea v-model="draft.notes" label="Notes" rows="4" variant="outlined" />
    </v-col>
  </v-row>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import CustomerSelect from '@/components/CustomerSelect.vue';
import MissingImage from '@/components/MissingImage.vue';
import PartSearchSelect from '@/components/parts/PartSearchSelect.vue';
import { formatRelativeDate } from '@/lib/job_dates';
import api from '@/plugins/axios';
import { usePartImagesStore } from '@/stores/part_images_store';

export type JobShipmentScheduleDraftEntry = {
  shipDate: string;
  qty: string;
  po: string;
  lineId: string;
};

export type JobShipmentRecordDraftEntry = {
  id: string;
  shippedAt: string;
  qty: string;
  po: string;
  lineId: string;
};

export type JobDraft = {
  customer: string | null;
  part: string | null;
  qty: string;
  actualProductionQty: string;
  status: JobStatus;
  dueDate: string;
  startedOn: string;
  completedOn: string;
  materialOrderedOn: string;
  materialOnHandOn: string;
  customerPo: string;
  priority: JobPriority;
  notes: string;
  shipmentSchedule: JobShipmentScheduleDraftEntry[];
  shipmentRecords: JobShipmentRecordDraftEntry[];
};

const props = defineProps<{
  modelValue: JobDraft;
  dueDateDisabled?: boolean;
  dueDateHint?: string;
}>();

const emit = defineEmits<(e: 'update:modelValue', value: JobDraft) => void>();

const draft = computed({
  get: () => props.modelValue,
  set: (value: JobDraft) => emit('update:modelValue', value),
});
const isDueDateDisabled = computed(() => Boolean(props.dueDateDisabled));
const resolvedDueDateHint = computed(
  () => props.dueDateHint || formatRelativeDateHint(draft.value.dueDate),
);
const selectedPart = ref<Part | null>(null);
const partImages = usePartImagesStore();
const selectedPartImage = computed(() => partImages.resolvePart(selectedPart.value));
const loadingPart = ref(false);
let partRequestId = 0;

function setMaterialDate(
  field: 'materialOrderedOn' | 'materialOnHandOn',
  value: string | null | undefined,
) {
  draft.value = {
    ...draft.value,
    [field]: value || '',
  };
}

// A focused number field steps its value on the mouse wheel. Dropping focus lets the wheel
// scroll the page instead of quietly changing the qty.
function blurNumberFieldOnWheel(event: WheelEvent) {
  const input = event.target;
  if (input instanceof HTMLInputElement && input === document.activeElement) input.blur();
}

const statusOptions = [
  { title: 'Open', value: 'open' },
  { title: 'In Process', value: 'in_process' },
  { title: 'Machining Complete', value: 'machining_complete' },
  { title: 'Closed', value: 'closed' },
];

const priorityOptions = [
  { title: 'Low', value: 'low' },
  { title: 'Normal', value: 'normal' },
  { title: 'Rush', value: 'rush' },
];

const requiredRule = (value: unknown) => {
  if (typeof value === 'string') return Boolean(value.trim()) || 'Required';
  return Boolean(value) || 'Required';
};

const qtyRule = (value: unknown) => {
  return Math.max(0, Number(value) || 0) >= 1 || 'Qty must be at least 1';
};

const actualProductionQtyRule = (value: unknown) => {
  return /^\d+$/.test(String(value).trim()) || 'Enter a whole number of at least 0';
};

function currentDateInputValue() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatRelativeDateHint(value: string) {
  return formatRelativeDate(value);
}

async function loadSelectedPart(partId: string | null) {
  if (!partId) {
    selectedPart.value = null;
    loadingPart.value = false;
    return;
  }

  const requestId = ++partRequestId;
  loadingPart.value = true;

  try {
    const { data } = await api.get<Part>(`/parts/${partId}`);
    if (requestId !== partRequestId) return;
    selectedPart.value = data;

    const selectedCustomerId =
      typeof data.customer === 'string' ? data.customer : data.customer?._id || null;
    if (!draft.value.customer && selectedCustomerId) {
      draft.value = {
        ...draft.value,
        customer: selectedCustomerId,
      };
    }
  } catch {
    if (requestId !== partRequestId) return;
    selectedPart.value = null;
  } finally {
    if (requestId === partRequestId) {
      loadingPart.value = false;
    }
  }
}

watch(
  () => draft.value.customer,
  (nextValue, previousValue) => {
    if (nextValue === previousValue) return;

    // During create-route prefill, customer and part can be set together.
    // Skip clearing on this initial hydration transition.
    if (!previousValue && nextValue && draft.value.part) {
      return;
    }

    // Keep the part selection when it still belongs to the selected customer.
    const selectedPartCustomer = selectedPart.value?.customer;
    const selectedPartCustomerId =
      typeof selectedPartCustomer === 'string'
        ? selectedPartCustomer
        : selectedPartCustomer?._id || null;

    if (
      draft.value.part &&
      nextValue &&
      selectedPartCustomerId &&
      String(selectedPartCustomerId) === String(nextValue)
    ) {
      return;
    }

    selectedPart.value = null;
    draft.value = {
      ...draft.value,
      part: null,
    };
  },
);

watch(
  () => draft.value.part,
  (value) => {
    void loadSelectedPart(value);
  },
  { immediate: true },
);

watch(
  () => draft.value.status,
  (value) => {
    if (value === 'in_process' && !draft.value.startedOn) {
      draft.value = {
        ...draft.value,
        startedOn: currentDateInputValue(),
      };
      return;
    }

    if (value === 'closed' && !draft.value.completedOn) {
      draft.value = {
        ...draft.value,
        completedOn: currentDateInputValue(),
      };
      return;
    }

    if (value !== 'closed' && draft.value.completedOn) {
      draft.value = {
        ...draft.value,
        completedOn: '',
      };
    }
  },
);
</script>

<style scoped>
.job-form__fields-column,
.job-form__preview-column {
  display: flex;
}

.job-form__fields {
  align-content: flex-start;
  row-gap: 14px;
}

.part-preview {
  --job-form-input-details-height: 28px;
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 100%;
}

/* The frame takes the height of the fields beside it and the image scales to fit inside, so a
   tall image on a wide screen can't stretch the form and spread the fields apart. */
.part-preview__frame {
  align-items: center;
  border: 1px dashed rgba(var(--v-theme-on-surface), 0.2);
  border-radius: 12px;
  display: flex;
  flex: 1;
  justify-content: center;
  overflow: hidden;
  position: relative;
  width: 100%;
}

.part-preview__image {
  height: calc(100% - 24px);
  left: 12px;
  object-fit: contain;
  position: absolute;
  top: 12px;
  width: calc(100% - 24px);
}

@media (max-width: 959px) {
  .job-form__fields-column,
  .job-form__preview-column {
    display: block;
  }

  .part-preview__frame {
    min-height: 220px;
  }
}
</style>
