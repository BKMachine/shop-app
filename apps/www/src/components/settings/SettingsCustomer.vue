<template>
  <div class="container">
    <SettingsTiles :items="customerTiles" white @create="create" @edit="edit" />
  </div>
  <v-dialog v-model="dialog" class="dialog">
    <v-card>
      <v-card-title>{{ cardTitle }}</v-card-title>
      <v-card-text>
        <v-form v-model="valid">
          <v-text-field
            v-model="editingItem.name"
            label="Name"
            :rules="[rules.required, rules.counter, rules.unique]"
          />
          <div class="logo-section py-2">
            <div class="logo-preview">
              <img
                v-if="editingItem.logo"
                alt=""
                class="logo-preview__img"
                :src="editingItem.logo"
              />
              <MissingImage v-else class="logo-preview__fallback" />
            </div>
            <div class="logo-section__content">
              <div class="text-title-small">Customer Logo</div>
              <div class="text-body-medium text-medium-emphasis">
                {{
                  editingItem.logo ? 'Manage the current logo image.' : 'Add a single logo image.'
                }}
              </div>
              <div class="d-flex align-center ga-2 pt-3">
                <v-btn
                  color="primary"
                  prepend-icon="mdi-image-edit-outline"
                  variant="elevated"
                  @click="imageManagerVisible = true"
                >
                  {{ editingItem.logo ? 'Edit Image' : 'Add Image' }}
                </v-btn>
                <v-btn
                  v-if="editingItem.logo"
                  color="error"
                  :loading="removingImage"
                  prepend-icon="mdi-image-remove-outline"
                  variant="outlined"
                  @click="deleteImageConfirmVisible = true"
                >
                  Remove Image
                </v-btn>
              </div>
              <div v-if="!editingItem._id" class="text-body-medium text-medium-emphasis pt-2">
                Logos stay staged while you are creating the customer. Saving will attach the
                current logo.
              </div>
            </div>
          </div>
          <div class="color-section py-2">
            <ColorWheel v-model="editingColor" :size="148" />
            <div class="color-section__content">
              <div class="text-title-small">Schedule Colour</div>
              <div class="text-body-medium text-medium-emphasis">
                Tiles for this customer's jobs on the schedule use this colour.
              </div>
              <div class="d-flex align-center ga-3 pt-3">
                <div class="color-swatch" :style="{ background: previewColor }" />
                <v-text-field
                  v-model="hexInput"
                  class="color-hex"
                  density="compact"
                  hide-details="auto"
                  label="Hex"
                  persistent-placeholder
                  placeholder="CCCCCC"
                  prefix="#"
                  :rules="[rules.hex]"
                  spellcheck="false"
                  variant="outlined"
                  @blur="syncHexInput"
                />
                <v-btn
                  v-if="editingItem.color"
                  prepend-icon="mdi-backup-restore"
                  size="small"
                  variant="text"
                  @click="editingColor = ''"
                >
                  Use Default
                </v-btn>
              </div>
            </div>
          </div>
          <v-text-field
            v-model="editingItem.homepage"
            append-inner-icon="mdi-open-in-new"
            label="Homepage"
            @click:append-inner="open"
          />
        </v-form>
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn color="success" :disabled="!valid" variant="elevated" @click="save">
          {{ actionText }}
        </v-btn>
        <v-btn color="red" variant="elevated" @click="close"> Cancel </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
  <ImageManagerDialog
    v-model="imageManagerVisible"
    :entity-id="editingItem._id"
    entity-type="customer"
    :has-image="Boolean(editingItem.logo)"
    :title="editingItem.name"
    @image-selected="onImageSelected"
    @images-selected="onImagesSelected"
  />
  <ConfirmDialog
    v-model="deleteImageConfirmVisible"
    confirm-text="Remove"
    :loading="removingImage"
    message="This will remove the current logo from this customer."
    title="Remove Customer Logo?"
    @confirm="removeLogo"
  />
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import ColorWheel from '@/components/ColorWheel.vue';
import ConfirmDialog from '@/components/ConfirmDialog.vue';
import ImageManagerDialog from '@/components/ImageManagerDialog.vue';
import MissingImage from '@/components/MissingImage.vue';
import SettingsTiles from '@/components/settings/SettingsTiles.vue';
import { customerColor } from '@/lib/schedule';
import api from '@/plugins/axios';
import { useCustomerStore } from '@/stores/customer_store';

const customerStore = useCustomerStore();
const dialog = ref(false);
const editingIndex = ref(-1);
const editingItem = ref<Customer>({} as Customer);
const valid = ref(true);
const imageManagerVisible = ref(false);
const deleteImageConfirmVisible = ref(false);
const removingImage = ref(false);
const draftLogo = ref<MyImageData | null>(null);

const isEditing = computed(() => editingIndex.value > -1);

const editingColor = computed({
  get: () => editingItem.value.color ?? '',
  set: (value: string) => {
    editingItem.value.color = value;
  },
});

/** `#rrggbb` from a typed hex (with or without `#`, 3 or 6 digits), '' for empty, or null. */
function parseHex(value: string | null | undefined): string | null {
  const trimmed = (value ?? '').trim().replace(/^#/, '');
  if (!trimmed) return '';
  if (/^[0-9a-f]{3}$/i.test(trimmed)) {
    return `#${[...trimmed].map((digit) => digit + digit).join('')}`.toLowerCase();
  }
  if (/^[0-9a-f]{6}$/i.test(trimmed)) return `#${trimmed}`.toLowerCase();
  return null;
}

/** The hex as typed, without its `#`; the colour only changes once it reads as a valid hex. */
const hexInput = ref('');

/** On leaving the field, show the colour in use: tidies `e53` to `EE5533`, drops invalid text. */
function syncHexInput() {
  hexInput.value = editingColor.value.replace(/^#/, '').toUpperCase();
}

watch(hexInput, (value) => {
  const parsed = parseHex(value);
  if (parsed !== null && parsed !== editingColor.value) editingColor.value = parsed;
});

// Follow the wheel and dialog opening, but leave the field alone while it is being typed in.
watch(
  editingColor,
  (color) => {
    if (parseHex(hexInput.value) !== color) hexInput.value = color.replace(/^#/, '').toUpperCase();
  },
  { immediate: true },
);

/** The colour the schedule will use, the default included. */
const previewColor = computed(() => customerColor(editingItem.value.color));

/** Customers whose tiles carry their colour, the default when none is set. */
const customerTiles = computed(() =>
  customerStore.customers.map((customer) => ({
    ...customer,
    color: customerColor(customer.color),
  })),
);

const cardTitle = computed(() => {
  const prefix = isEditing.value ? 'Edit' : 'Add';
  return prefix + ' Customer';
});

const actionText = computed(() => {
  return isEditing.value ? 'Update' : 'Save';
});

function create() {
  editingIndex.value = -1;
  editingItem.value = {} as Customer;
  draftLogo.value = null;
  dialog.value = true;
}

function edit(i: number) {
  editingIndex.value = i;
  const editingCustomer = customerStore.customers[editingIndex.value];
  if (editingCustomer) editingItem.value = { ...editingCustomer };
  draftLogo.value = null;
  dialog.value = true;
}

async function close() {
  if (!editingItem.value._id && draftLogo.value?.id) {
    await api.delete(`/images/uploads/${draftLogo.value.id}`).catch(() => undefined);
  }

  draftLogo.value = null;
  editingItem.value.logo = '';
  dialog.value = false;
  imageManagerVisible.value = false;
  deleteImageConfirmVisible.value = false;
}

const names = computed(() => {
  return customerStore.customers.map((x) => x.name.toLowerCase());
});

const rules = {
  required: (value) => !!value || 'Required',
  counter: (value) => value.length <= 20 || 'Max 20 characters',
  hex: (value) => parseHex(value) !== null || 'Invalid hex colour',
  unique: (value) =>
    isEditing.value || !names.value.includes(value.toLowerCase()) || 'Name already used',
} satisfies Rules;
async function save() {
  if (editingIndex.value === -1) {
    const saved = await customerStore.add(editingItem.value, draftLogo.value?.id);
    if (saved) {
      editingItem.value = { ...saved };
      draftLogo.value = null;
    }
  } else {
    await customerStore.update(editingItem.value);
  }
  dialog.value = false;
}

function open() {
  window.open(editingItem.value.homepage, '_blank');
}

function onImageSelected(payload: { imageId: string; url: string; isMain?: boolean }) {
  editingItem.value.logo = payload.url;
  if (editingItem.value._id) {
    customerStore.updateCustomerLogo(editingItem.value._id, payload.url);
  }
}

async function onImagesSelected(payload: {
  images: { imageId: string; url: string; isMain?: boolean; createdAt?: string }[];
}) {
  const selectedImage = payload.images[0];
  if (!selectedImage || editingItem.value._id) return;

  const previousDraftId = draftLogo.value?.id;
  draftLogo.value = {
    id: selectedImage.imageId,
    url: selectedImage.url,
    createdAt: selectedImage.createdAt || new Date().toISOString(),
    isMain: true,
  };

  if (previousDraftId && previousDraftId !== selectedImage.imageId) {
    await api.delete(`/images/uploads/${previousDraftId}`).catch(() => undefined);
  }
}

async function removeLogo() {
  removingImage.value = true;
  try {
    if (!editingItem.value._id) {
      const draftImageId = draftLogo.value?.id;
      if (!draftImageId) return;

      await api.delete(`/images/uploads/${draftImageId}`);
      draftLogo.value = null;
      editingItem.value.logo = '';
      deleteImageConfirmVisible.value = false;
      return;
    }

    const removed = await customerStore.removeCustomerLogo(editingItem.value._id);
    if (removed) {
      editingItem.value.logo = '';
      deleteImageConfirmVisible.value = false;
    }
  } finally {
    removingImage.value = false;
  }
}
</script>

<style scoped>
.container {
  display: flex;
  flex-wrap: wrap;
}
.dialog {
  max-width: 700px;
}
.logo-preview {
  height: 80px;
  width: 80px;
  border: 1px solid #ababab;
  border-radius: 10px;
  padding: 5px;
  display: flex;
  align-items: center;
  justify-content: center;
}
.logo-preview__img {
  width: 100%;
}
.logo-preview__fallback {
  width: 100%;
  height: 100%;
  border-radius: 10px;
}
.logo-section {
  display: flex;
  align-items: center;
  gap: 1rem;
}
.logo-section__content {
  flex: 1;
}
.color-section {
  display: flex;
  align-items: center;
  gap: 1rem;
  flex-wrap: wrap;
}
.color-section__content {
  flex: 1 1 220px;
}
.color-hex {
  flex: 0 0 150px;
}
.color-swatch {
  width: 32px;
  height: 32px;
  border: 1px solid rgb(0 0 0 / 25%);
  border-radius: 8px;
}
</style>
