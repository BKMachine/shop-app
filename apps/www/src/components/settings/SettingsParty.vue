<template>
  <div class="container">
    <SettingsTiles :items="tiles ?? items" :white="white" @create="create" @edit="edit" />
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
              <div class="text-title-small">{{ noun }} Logo</div>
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
                Logos stay staged while you are creating the {{ lowerNoun }}. Saving will attach the
                current logo.
              </div>
            </div>
          </div>
          <slot :item="editingItem" name="before-homepage" />
          <v-text-field
            v-model="editingItem.homepage"
            append-inner-icon="mdi-open-in-new"
            label="Homepage"
            @click:append-inner="open"
          />
          <slot :item="editingItem" name="after-homepage" />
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
    :entity-type="entityType"
    :has-image="Boolean(editingItem.logo)"
    :title="editingItem.name"
    @image-selected="onImageSelected"
    @images-selected="onImagesSelected"
  />
  <ConfirmDialog
    v-model="deleteImageConfirmVisible"
    confirm-text="Remove"
    :loading="removingImage"
    :message="`This will remove the current logo from this ${lowerNoun}.`"
    :title="`Remove ${noun} Logo?`"
    @confirm="removeLogo"
  />
</template>

<script setup lang="ts" generic="T extends PartyFields & { _id: string }">
/**
 * The settings grid and edit dialog for a party with a name, logo and homepage: customers,
 * suppliers, shippers and vendors. Each passes its own store's calls, and any fields of its own
 * through the `before-homepage` and `after-homepage` slots.
 */
import { computed, ref } from 'vue';
import ConfirmDialog from '@/components/ConfirmDialog.vue';
import ImageManagerDialog from '@/components/ImageManagerDialog.vue';
import MissingImage from '@/components/MissingImage.vue';
import SettingsTiles from '@/components/settings/SettingsTiles.vue';
import api from '@/plugins/axios';

interface PartyActions<Item> {
  add: (item: Item, tempImageId?: string) => Promise<Item | null>;
  update: (item: Item) => Promise<void>;
  updateLogo: (id: string, logo: string) => void;
  removeLogo: (id: string) => Promise<boolean>;
}

const props = defineProps<{
  items: T[];
  /** What the grid shows, when it differs from `items` (the customers' colours). */
  tiles?: { _id: string; name: string; logo?: string | null; color?: string | null }[];
  white?: boolean;
  /** The kind of party, capitalised, as in "Edit Customer". */
  noun: string;
  entityType: 'customer' | 'supplier' | 'shipper' | 'vendor';
  actions: PartyActions<T>;
}>();

defineSlots<{
  'before-homepage'?: (props: { item: T }) => unknown;
  'after-homepage'?: (props: { item: T }) => unknown;
}>();

const dialog = ref(false);
const editingIndex = ref(-1);
const editingItem = ref({} as T);
const valid = ref(true);
const imageManagerVisible = ref(false);
const deleteImageConfirmVisible = ref(false);
const removingImage = ref(false);
const draftLogo = ref<MyImageData | null>(null);

const lowerNoun = computed(() => props.noun.toLowerCase());
const isEditing = computed(() => editingIndex.value > -1);

const cardTitle = computed(() => {
  const prefix = isEditing.value ? 'Edit' : 'Add';
  return `${prefix} ${props.noun}`;
});

const actionText = computed(() => {
  return isEditing.value ? 'Update' : 'Save';
});

function create() {
  editingIndex.value = -1;
  editingItem.value = {} as T;
  draftLogo.value = null;
  dialog.value = true;
}

function edit(i: number) {
  editingIndex.value = i;
  const item = props.items[editingIndex.value];
  if (item) editingItem.value = { ...item };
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
  return props.items.map((x) => x.name.toLowerCase());
});

const rules = {
  required: (value) => !!value || 'Required',
  counter: (value) => value.length <= 20 || 'Max 20 characters',
  unique: (value) =>
    isEditing.value || !names.value.includes(value.toLowerCase()) || 'Name already used',
} satisfies Rules;

async function save() {
  if (editingIndex.value === -1) {
    const saved = await props.actions.add(editingItem.value, draftLogo.value?.id);
    if (saved) {
      editingItem.value = { ...saved };
      draftLogo.value = null;
    }
  } else {
    await props.actions.update(editingItem.value);
  }
  dialog.value = false;
}

function open() {
  window.open(editingItem.value.homepage, '_blank');
}

function onImageSelected(payload: { imageId: string; url: string; isMain?: boolean }) {
  editingItem.value.logo = payload.url;
  if (editingItem.value._id) {
    props.actions.updateLogo(editingItem.value._id, payload.url);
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

    const removed = await props.actions.removeLogo(editingItem.value._id);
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
</style>
