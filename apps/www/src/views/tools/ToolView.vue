<template>
  <div v-if="loading" class="d-flex justify-center align-center loading">
    <BkLogoSpinner :size="120" />
  </div>
  <v-container v-else class="container">
    <div class="title text-center">
      <h1>{{ tool.description || 'New Tool' }}</h1>
    </div>
    <div class="d-flex align-center justify-space-between py-4">
      <div class="tool-img-wrapper">
        <img v-if="tool.img" alt="" class="tool-img image-tile" :src="tool.img" />
        <MissingImage v-else class="tool-img tool-img-fallback" />
      </div>
      <div class="d-flex">
        <div class="d-flex align-center flex-column mr-4">
          <div class="d-flex flex-column align-center">
            <div class="stock">{{ tool.stock }}</div>
            <div>In Stock</div>
            <div class="location">
              <span v-if="tool.location"> {{ tool.location }}</span>
              <span v-if="tool.position"> | {{ tool.position }}</span>
            </div>
          </div>
        </div>
        <div class="d-flex flex-column align-end justify-center">
          <v-chip
            v-if="lowStockLabel"
            class="tool-status-chip"
            color="error"
            density="comfortable"
            prepend-icon="mdi-alert-circle-outline"
            :title="lowStockTitle"
            variant="tonal"
          >
            {{ lowStockLabel }}
          </v-chip>
          <v-chip
            v-if="tool.onOrder"
            class="tool-status-chip"
            density="comfortable"
            prepend-icon="mdi-truck-outline"
            :title="formattedOrderedOn"
            variant="outlined"
          >
            On order
          </v-chip>
          <v-chip
            v-if="tool.autoReorder"
            class="tool-status-chip"
            density="comfortable"
            prepend-icon="mdi-autorenew"
            title="Goes on the reorder email when stock reaches the minimum"
            variant="outlined"
          >
            Auto reorder
          </v-chip>
        </div>
      </div>
    </div>
    <div class="tab-bar mb-4">
      <v-tabs v-model="tab" class="tab-bar__tabs" color="primary" show-arrows>
        <v-tab value="general"> General </v-tab>
        <v-tab value="stock"> Stock </v-tab>
        <v-tab value="tech"> Technical </v-tab>
      </v-tabs>
      <div class="tab-bar__actions d-flex align-center">
        <v-btn
          v-if="tool.orderLink"
          class="mr-2"
          density="comfortable"
          prepend-icon="mdi-cart-outline"
          variant="tonal"
          @click="openLink(tool.orderLink)"
        >
          Order Page
        </v-btn>
        <v-btn
          v-if="tool.productLink"
          class="mr-2"
          density="comfortable"
          prepend-icon="mdi-open-in-new"
          variant="tonal"
          @click="openLink(tool.productLink)"
        >
          Product Page
        </v-btn>
        <v-btn
          v-if="tool.techDataLink"
          class="mr-2"
          density="comfortable"
          prepend-icon="mdi-speedometer"
          variant="tonal"
          @click="openLink(tool.techDataLink)"
        >
          Tech Data
        </v-btn>
        <v-btn
          class="mr-2"
          color="success"
          density="comfortable"
          :disabled="!canSaveTool"
          prepend-icon="mdi-content-save-outline"
          variant="elevated"
          @click="saveTool"
        >
          Save
        </v-btn>
      </div>
    </div>
    <v-form ref="form" v-model="valid">
      <!-- A card under the tab bar, like the job page, so the fields sit on a panel. -->
      <v-card>
        <v-window v-model="tab" class="tab-window pa-4">
          <v-window-item value="general">
            <v-row no-gutters>
              <v-text-field
                v-model="tool.description"
                label="Description"
                :rules="[rules.required]"
              />
            </v-row>
            <v-row no-gutters>
              <v-col cols="6">
                <v-text-field
                  v-model="tool.item"
                  class="mr-2"
                  :error-messages="itemUniqueError ? [itemUniqueError] : []"
                  label="Product Number"
                  :loading="checkingItemUnique"
                  :rules="[rules.required, rules.uniqueItem]"
                  @blur="checkItemUnique"
                >
                  <template #append-inner>
                    <v-icon icon="mdi-barcode" />
                    <v-icon class="ml-2" icon="mdi-printer-outline" @click="requestPrintItem" />
                    <v-icon class="ml-2" icon="mdi-content-copy" @click="copyItem(tool.item)" />
                  </template>
                </v-text-field>
              </v-col>
              <v-col cols="6">
                <v-combobox
                  v-model="barcodeEntries"
                  chips
                  class="barcode-combobox ml-2"
                  closable-chips
                  :error-messages="barcodeUniqueError ? [barcodeUniqueError] : []"
                  label="Barcodes"
                  :loading="checkingBarcodeUnique"
                  multiple
                  :rules="[rules.barcodeEntries, rules.uniqueBarcodes]"
                  @blur="checkBarcodeUnique"
                >
                  <template #append-inner>
                    <v-icon icon="mdi-barcode" />
                    <v-icon class="ml-2" icon="mdi-printer-outline" @click="requestPrintItem" />
                    <v-icon
                      class="ml-2"
                      icon="mdi-content-copy"
                      @click="copyItem(barcodeEntries.join('\n'))"
                    />
                  </template>
                </v-combobox>
              </v-col>
            </v-row>
            <v-row no-gutters>
              <v-col cols="6"> <VendorSelect v-model="tool.vendor" class="mr-2" /> </v-col>
              <v-col cols="6">
                <v-select
                  v-model="tool.coating"
                  class="ml-2"
                  clearable
                  :items="coatings"
                  label="Coating"
                />
              </v-col>
            </v-row>
            <v-row no-gutters>
              <v-text-field
                v-model="tool.productLink"
                append-inner-icon="mdi-link"
                label="Product Page Link"
              />
            </v-row>
            <v-row no-gutters>
              <v-text-field
                v-model="tool.techDataLink"
                append-inner-icon="mdi-link"
                label="Speed & Feeds Link"
              />
            </v-row>
            <v-row no-gutters>
              <v-col cols="12">
                <div class="d-flex align-center justify-space-between flex-wrap ga-3 py-2">
                  <div>
                    <div class="text-title-small">Tool Image</div>
                    <div class="text-body-medium text-medium-emphasis">
                      {{
                        tool.img
                          ? 'Manage the current tool image.'
                          : 'Add a single image for this tool.'
                      }}
                    </div>
                  </div>
                  <div class="d-flex align-center ga-2">
                    <v-btn
                      color="primary"
                      prepend-icon="mdi-image-edit-outline"
                      variant="elevated"
                      @click="imageManagerVisible = true"
                    >
                      {{ tool.img ? 'Edit Image' : 'Add Image' }}
                    </v-btn>
                    <v-btn
                      v-if="tool.img"
                      color="error"
                      :loading="removingImage"
                      prepend-icon="mdi-image-remove-outline"
                      variant="outlined"
                      @click="deleteImageConfirmVisible = true"
                    >
                      Remove Image
                    </v-btn>
                  </div>
                </div>
                <div v-if="!tool._id" class="text-body-medium text-medium-emphasis pt-2">
                  Images stay staged while you are creating the tool. Saving the tool will attach
                  the current image.
                </div>
              </v-col>
            </v-row>
          </v-window-item>

          <v-window-item value="stock">
            <v-row align="center" class="mb-4" no-gutters>
              <v-dialog v-model="manualOrderDialog" max-width="500">
                <template #activator="{ props: activatorProps }">
                  <v-btn
                    v-bind="activatorProps"
                    color="accent"
                    density="comfortable"
                    :disabled="!manualOrderEnabled"
                    elevation="2"
                    prepend-icon="mdi-cart-arrow-down"
                    title="Add to the reorder report until stock is received"
                    variant="tonal"
                  >
                    Manual order
                  </v-btn>
                </template>

                <template #default>
                  <v-card>
                    <v-card-title>Manual Order</v-card-title>
                    <v-card-text>
                      <div>
                        How many would you like to order? The tool will show on the reorder report
                        and in the tooling email until stock is received.
                      </div>
                      <v-text-field
                        v-model.number="manualOrderAmount"
                        class="mt-4"
                        hide-details
                        label="Amount"
                        min="1"
                        type="number"
                        @keydown="isNumber"
                        @keydown.enter="addManualOrder"
                      />
                    </v-card-text>
                    <v-card-actions>
                      <v-spacer />
                      <v-btn
                        color="success"
                        :disabled="!isValidManualOrderAmount"
                        :loading="manualOrderSaving"
                        variant="elevated"
                        @click="addManualOrder"
                      >
                        Order
                      </v-btn>
                      <v-btn color="red" variant="elevated" @click="closeManualOrderDialog">
                        Cancel
                      </v-btn>
                    </v-card-actions>
                  </v-card>
                </template>
              </v-dialog>
              <v-chip
                v-if="tool.manualOrderQty"
                class="ml-3"
                closable
                color="accent"
                density="comfortable"
                title="Remove the manual order"
                @click:close="cancelManualOrder"
              >
                Manual Order: {{ tool.manualOrderQty }}
              </v-chip>
              <v-switch
                v-model="tool.autoReorder"
                class="ml-6"
                color="accent"
                density="compact"
                hide-details
                label="Auto Reorder"
              />
              <v-checkbox
                v-model="tool.onOrder"
                class="ml-3"
                color="accent"
                density="compact"
                hide-details
                :label="formattedOrderedOn"
                @click="tool.orderedOn = undefined"
              />
            </v-row>

            <v-row no-gutters>
              <v-col cols="3">
                <v-text-field
                  v-model.number="tool.stock"
                  class="mr-2"
                  label="Stock Qty"
                  min="0"
                  type="number"
                  @keydown="isNumber($event)"
                />
              </v-col>
              <v-col cols="3"> <SupplierSelect v-model="tool.supplier" class="mr-2" /> </v-col>
              <v-col cols="6">
                <v-text-field
                  v-model="tool.orderLink"
                  append-inner-icon="mdi-link"
                  class="ml-2"
                  label="Order Link"
                />
              </v-col>
            </v-row>
            <v-row no-gutters>
              <v-col cols="3"> <ToolLocationSelect v-model="tool.location" /> </v-col>
              <v-col cols="3">
                <v-text-field
                  v-model="tool.position"
                  class="mr-2"
                  label="Position"
                  @update:model-value="tool.position = tool.position?.toUpperCase()"
                >
                  <template #append-inner>
                    <v-icon icon="mdi-map-marker-outline" @click="gotoLocation" />
                    <v-icon class="ml-2" icon="mdi-printer-outline" @click="printLocation" />
                  </template>
                </v-text-field>
              </v-col>
              <v-col cols="6">
                <v-row no-gutters>
                  <v-col cols="4">
                    <CurrencyInput v-model="tool.cost" class="ml-2" label="Cost" />
                  </v-col>
                  <v-col cols="4">
                    <v-text-field
                      v-model.number="tool.reorderQty"
                      class="mx-2"
                      label="Reorder Qty"
                      min="0"
                      type="number"
                      @keydown="isNumber($event)"
                    />
                  </v-col>
                  <v-col cols="4">
                    <v-text-field
                      v-model.number="tool.reorderThreshold"
                      label="Min Stock Qty"
                      min="0"
                      type="number"
                      @keydown="isNumber($event)"
                    />
                  </v-col>
                </v-row>
              </v-col>
            </v-row>
            <v-row no-gutters> <v-col cols="12"> </v-col> </v-row>
            <ToolStockGraph
              v-if="tool._id"
              :id="tool._id"
              :current-cost="tool.cost"
              :current-stock="tool.stock"
              :reorder-threshold="tool.reorderThreshold"
            />
          </v-window-item>

          <v-window-item value="tech">
            <v-row>
              <v-col col="3">
                <v-autocomplete
                  v-model="tool.toolType"
                  clearable
                  :items="types"
                  label="Tool Type"
                />
              </v-col>
              <v-col cols="3">
                <v-text-field
                  v-model.number="tool.flutes"
                  :label="fluteText"
                  min="0"
                  type="number"
                  @keydown="isNumber($event)"
                />
              </v-col>
              <v-col cols="3">
                <v-text-field
                  v-if="showMillingOpts"
                  v-model="cuttingDiaInput"
                  inputmode="decimal"
                  label="Cutting Dia"
                  min="0"
                  type="text"
                  @blur="normalizeDecimalField('cuttingDia')"
                  @keydown="isNumber($event)"
                  @update:model-value="updateDecimalField('cuttingDia', $event)"
                />
              </v-col>
              <v-col cols="3">
                <v-text-field
                  v-if="showMillingOpts"
                  v-model="fluteLengthInput"
                  inputmode="decimal"
                  label="Flute Length"
                  min="0"
                  type="text"
                  @blur="normalizeDecimalField('fluteLength')"
                  @keydown="isNumber($event)"
                  @update:model-value="updateDecimalField('fluteLength', $event)"
                />
              </v-col>
            </v-row>
            <v-row>
              <v-col cols="12">
                <IsoMaterialSelector v-model="tool.isoMaterials" />
                <div class="text-body-small text-medium-emphasis pt-2">
                  Click each ISO group to cycle through Off, Acceptable, and Recommended.
                </div>
              </v-col>
            </v-row>
          </v-window-item>
        </v-window>
      </v-card>
    </v-form>
    <ImageManagerDialog
      v-model="imageManagerVisible"
      :entity-id="tool._id"
      entity-type="tool"
      :has-image="Boolean(tool.img)"
      :title="tool.description"
      @image-selected="onToolImageSelected"
      @images-selected="onToolImagesSelected"
    />
    <ConfirmDialog
      v-model="deleteImageConfirmVisible"
      confirm-text="Remove"
      :loading="removingImage"
      message="This will remove the current image from this tool."
      title="Remove Tool Image?"
      @confirm="removeConfirmedToolImage"
    />
    <ConfirmDialog
      v-model="printWithoutImageDialog.visible"
      cancel-text="No"
      confirm-text="Yes"
      :message="printWithoutImageDialog.message"
      title="Print Without Image?"
      @confirm="confirmPrintWithoutImage"
    />
    <LeaveUnsavedChangesDialog
      v-model="leaveDialogVisible"
      :changes="changedToolFields"
      :confirm-disabled="!canSaveTool"
      :loading="saveFlag"
      @confirm="saveAndContinue"
      @discard="leaveWithoutSaving"
    />
  </v-container>
</template>

<script setup lang="ts">
import isEqual from 'lodash/isEqual';
import { DateTime } from 'luxon';
import { computed, onBeforeMount, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router';
import BkLogoSpinner from '@/components/BkLogoSpinner.vue';
import ConfirmDialog from '@/components/ConfirmDialog.vue';
import CurrencyInput from '@/components/CurrencyInput.vue';
import ImageManagerDialog from '@/components/ImageManagerDialog.vue';
import LeaveUnsavedChangesDialog from '@/components/LeaveUnsavedChangesDialog.vue';
import MissingImage from '@/components/MissingImage.vue';
import IsoMaterialSelector from '@/components/materials/IsoMaterialSelector.vue';
import SupplierSelect from '@/components/SupplierSelect.vue';
import ToolStockGraph from '@/components/ToolStockGraph.vue';
import ToolLocationSelect from '@/components/tools/ToolLocationSelect.vue';
import VendorSelect from '@/components/VendorSelect.vue';
import { getErrorMessage } from '@/lib/errors';
import axios from '@/plugins/axios';
import printer from '@/plugins/printer';
import { isToolCategory } from '@/plugins/toolCategories';
import { formatCost, isNumber } from '@/plugins/utils';
import { toastError, toastSuccess } from '@/plugins/vue-toast-notification';
import router from '@/router';
import { useSupplierStore } from '@/stores/supplier_store';
import { useToolCategoryStore } from '@/stores/tool_category_store';
import { useToolStore } from '@/stores/tool_store';
import { useVendorStore } from '@/stores/vendor_store';

const toolCategoryStore = useToolCategoryStore();
const supplierStore = useSupplierStore();
const toolStore = useToolStore();
const vendorStore = useVendorStore();

const defaultToolValues: Partial<Tool> = {
  stock: 0,
  reorderThreshold: 0,
  reorderQty: 0,
  manualOrderQty: 0,
  autoReorder: false,
  onOrder: false,
  flutes: 0,
  cost: 0,
  isoMaterials: 0,
};

const tool = ref<Tool>({ ...defaultToolValues } as Tool);
const toolOriginal = ref<Tool>({ ...defaultToolValues } as Tool);

const category = ref<ToolCategory>('milling');
const tab = ref<'general' | 'stock' | 'tech'>(import.meta.env.PROD ? 'general' : 'stock');
const id = computed(() => router.currentRoute.value.params.id);
const valid = ref(false);
const loading = ref(false);
const saveFlag = ref(false);
const imageManagerVisible = ref(false);
const draftToolImage = ref<MyImageData | null>(null);
const deleteImageConfirmVisible = ref(false);
const printWithoutImageDialog = ref({
  visible: false,
  message: '',
});
const removingImage = ref(false);
const itemUniqueError = ref('');
const barcodeUniqueError = ref('');
const checkingItemUnique = ref(false);
const checkingBarcodeUnique = ref(false);
const cuttingDiaInput = ref('');
const fluteLengthInput = ref('');
const leaveDialogVisible = ref(false);
const pendingNavigationTarget = ref<string | null>(null);
const skipUnsavedChangesGuard = ref(false);

type DecimalFieldKey = 'cuttingDia' | 'fluteLength';

function setTabFromQuery() {
  const routeTab = router.currentRoute.value.query.tab;
  const validTabs = ['general', 'stock', 'tech'] as const;

  if (typeof routeTab === 'string' && validTabs.includes(routeTab as (typeof validTabs)[number])) {
    tab.value = routeTab as typeof tab.value;
  }
}

onBeforeMount(() => {
  // Get tool category from local storage to determine which tab to show
  const type = window.localStorage.getItem('type');
  // Default to milling tab
  category.value = isToolCategory(type) ? type : 'milling';
});

onMounted(() => {
  const routeName = router.currentRoute.value.name;
  const routeParams = router.currentRoute.value.params;

  setTabFromQuery();

  if (routeName === 'createTool') {
    tool.value = { ...defaultToolValues, category: category.value } as Tool;
    toolOriginal.value = { ...tool.value };
    syncDecimalInputs();
  }

  // Fetch the tool from the DB if we are viewing a tool and not creating a new tool
  if (routeName === 'viewTool') fetchTool();

  // Fetch the tool from the DB if the route changes
  watch(id, () => {
    setTabFromQuery();
    fetchTool();
  });

  // Update tool if changed from another user
  watch(toolStore.toolUpdateSignal, () => {
    if (routeName !== 'viewTool') return;
    if (toolStore.toolUpdateSignal.id === '') return;
    if (routeParams.id !== toolStore.toolUpdateSignal.id) return;
    // Alert user that the currently viewed tool has updated if not the user that did the update
    // but only if changes are currently being made
    if (!isEqual(tool.value, toolOriginal.value) && saveFlag.value === false) {
      alert('Tool was updated. Local changes will be lost.');
    }
    fetchTool(false);
  });
});

watch(tab, (newTab) => {
  const query = router.currentRoute.value.query;
  if (query.tab === newTab) return;

  router.replace({
    query: {
      ...query,
      tab: newTab,
    },
  });
});

watch(
  () => tool.value.item,
  () => {
    itemUniqueError.value = '';
  },
);

onBeforeUnmount(() => {
  // Store the tool we were viewing to slightly highlight the row in the tool list
  toolStore.setLastId(tool.value._id);
});

function fetchTool(showSpinner: boolean = true) {
  const { id } = router.currentRoute.value.params;
  if (showSpinner) loading.value = true;
  axios
    .get(`/tools/${id}`)
    .then(({ data }: { data: Tool }) => {
      tool.value = { ...data };
      toolOriginal.value = { ...data };
      syncDecimalInputs();
    })
    .catch(() => {
      alert('Tool not found.');
    })
    .finally(() => {
      loading.value = false;
    });
}

async function persistTool() {
  if (!canSaveTool.value) return false;

  const routeName = router.currentRoute.value.name;

  saveFlag.value = true;
  let saved = false;
  if (routeName === 'createTool') {
    await toolStore
      .add({ ...tool.value, category: category.value }, draftToolImage.value?.id)
      .then((savedTool) => {
        saved = true;
        draftToolImage.value = null;
        tool.value = { ...savedTool };
        toastSuccess('Tool added successfully');
      })
      .catch((error: unknown) => {
        toastError(getToolSaveErrorMessage(error, 'Unable to add tool'));
      });
  } else if (routeName === 'viewTool') {
    await toolStore
      .update(tool.value)
      .then(() => {
        saved = true;
        toastSuccess('Tool updated successfully');
      })
      .catch((error: unknown) => {
        toastError(getToolSaveErrorMessage(error, 'Unable to update tool'));
      });
  }
  saveFlag.value = false;

  if (saved) {
    toolOriginal.value = { ...tool.value };
    syncDecimalInputs();
  }

  return saved;
}

async function saveTool() {
  const saved = await persistTool();
  if (!saved) return;

  skipUnsavedChangesGuard.value = true;
  router.back();
}

async function saveAndContinue() {
  const target = pendingNavigationTarget.value;
  if (!target) return;

  const saved = await persistTool();
  if (!saved) return;

  leaveDialogVisible.value = false;
  pendingNavigationTarget.value = null;
  skipUnsavedChangesGuard.value = true;
  await router.push(target);
}

async function leaveWithoutSaving() {
  const target = pendingNavigationTarget.value;
  if (!target) return;

  leaveDialogVisible.value = false;
  pendingNavigationTarget.value = null;
  skipUnsavedChangesGuard.value = true;
  await router.push(target);
}

function onToolImageSelected(payload: { imageId: string; url: string; isMain?: boolean }) {
  tool.value.img = payload.url;
  if (tool.value._id) {
    toolStore.updateToolImage(tool.value._id, payload.url);
  }
}

async function onToolImagesSelected(payload: {
  images: { imageId: string; url: string; isMain?: boolean; createdAt?: string }[];
}) {
  const selectedImage = payload.images[0];
  if (!selectedImage || tool.value._id) return;

  const previousDraftId = draftToolImage.value?.id;
  draftToolImage.value = {
    id: selectedImage.imageId,
    url: selectedImage.url,
    createdAt: selectedImage.createdAt || new Date().toISOString(),
    isMain: true,
  };

  if (previousDraftId && previousDraftId !== selectedImage.imageId) {
    try {
      await axios.delete(`/images/uploads/${previousDraftId}`);
    } catch {
      // Keep the newly staged image even if temp cleanup fails.
    }
  }
}

function removeConfirmedToolImage() {
  removeToolImage();
}

async function removeToolImage() {
  removingImage.value = true;
  try {
    if (!tool.value._id) {
      const draftImageId = draftToolImage.value?.id;
      if (!draftImageId) return;

      await axios.delete(`/images/uploads/${draftImageId}`);
      draftToolImage.value = null;
      tool.value.img = '';
      deleteImageConfirmVisible.value = false;
      toastSuccess('Staged tool image removed');
      return;
    }

    await axios.delete(`/images/entities/tool/${tool.value._id}/image`);
    tool.value.img = '';
    toolStore.updateToolImage(tool.value._id, '');
    deleteImageConfirmVisible.value = false;
    toastSuccess('Tool image removed');
  } catch {
    toastError('Unable to remove tool image');
  } finally {
    removingImage.value = false;
  }
}

function openLink(link: string | undefined) {
  if (!link) return;
  window.open(link, '_blank');
}

function getToolSaveErrorMessage(error: unknown, fallback: string) {
  const responseMessage = getErrorMessage(error, '');

  if (responseMessage.startsWith('Scan code already exists:')) {
    const duplicateScanCode = responseMessage.replace('Scan code already exists:', '').trim();
    if (duplicateScanCode) {
      return `Barcode ${duplicateScanCode} already exists on another tool.`;
    }
    return 'This barcode already exists on another tool.';
  }

  if (responseMessage === 'Tool scan codes must be unique.') {
    return 'Each barcode on a tool must be unique.';
  }

  return responseMessage || fallback;
}

/* FORM VALIDATION */

function normalizeComparableString(value: string | undefined | null) {
  if (value == null) return undefined;
  return value.trim() === '' ? undefined : value;
}

function normalizeComparableNumber(value: number | undefined | null) {
  if (value == null || Number.isNaN(value)) return undefined;
  return value;
}

function normalizeComparableEntity(value: { _id: string } | string | undefined | null) {
  if (!value) return undefined;
  return typeof value === 'string' ? value : value._id;
}

function normalizeComparableScanCodes(values: Array<string | undefined | null>) {
  return [...new Set(values.map((value) => normalizeScanCode(value)).filter(Boolean))];
}

function formatComparableEntityName(
  value: { _id: string; name?: string } | string | undefined | null,
  entities: Array<{ _id: string; name: string }>,
) {
  if (!value) return 'Empty';
  if (typeof value === 'object' && value.name) return value.name;

  const id = typeof value === 'string' ? value : value._id;
  return entities.find((entity) => entity._id === id)?.name ?? id;
}

function toComparableTool(toolValue: Tool) {
  return {
    ...toolValue,
    description: normalizeComparableString(toolValue.description),
    item: normalizeComparableString(toolValue.item),
    barcodeEntries: normalizeComparableScanCodes([
      toolValue.barcode,
      ...(toolValue.barcodes ?? []),
    ]),
    coating: normalizeComparableString(toolValue.coating),
    toolType: normalizeComparableString(toolValue.toolType),
    productLink: normalizeComparableString(toolValue.productLink),
    techDataLink: normalizeComparableString(toolValue.techDataLink),
    orderLink: normalizeComparableString(toolValue.orderLink),
    orderedOn: normalizeComparableString(toolValue.orderedOn),
    manualOrderQty: toolValue.manualOrderQty || 0,
    location: normalizeComparableString(toolValue.location),
    position: normalizeComparableString(toolValue.position),
    flutes: normalizeComparableNumber(toolValue.flutes),
    cuttingDia: normalizeComparableNumber(toolValue.cuttingDia),
    fluteLength: normalizeComparableNumber(toolValue.fluteLength),
    vendor: normalizeComparableEntity(toolValue.vendor),
    supplier: normalizeComparableEntity(toolValue.supplier),
  };
}

const comparableTool = computed(() => toComparableTool(tool.value));
const comparableOriginalTool = computed(() => toComparableTool(toolOriginal.value));

const barcodeEntries = computed<string[]>({
  get() {
    return normalizeComparableScanCodes([tool.value.barcode, ...(tool.value.barcodes ?? [])]);
  },
  set(values) {
    const normalizedValues = normalizeComparableScanCodes(values);
    tool.value.barcode = normalizedValues[0] || '';
    tool.value.barcodes = normalizedValues.slice(1);
  },
});

const REQUIRED_MESSAGE = 'Required';

const comparableFieldLabels = {
  description: 'Description',
  item: 'Product Number',
  barcodeEntries: 'Barcodes',
  vendor: 'Vendor',
  coating: 'Coating',
  productLink: 'Product Page Link',
  techDataLink: 'Speed & Feeds Link',
  autoReorder: 'Auto Reorder',
  onOrder: 'On Order',
  orderedOn: 'Ordered On',
  stock: 'Stock Qty',
  supplier: 'Supplier',
  orderLink: 'Order Link',
  location: 'Location',
  position: 'Position',
  cost: 'Cost',
  reorderQty: 'Reorder Qty',
  reorderThreshold: 'Min Stock Qty',
  manualOrderQty: 'Manual Order Qty',
  toolType: 'Tool Type',
  flutes: 'Flutes',
  cuttingDia: 'Cutting Dia',
  fluteLength: 'Flute Length',
} satisfies Partial<Record<keyof ReturnType<typeof toComparableTool>, string>>;

function formatChangedFieldValue(
  key: keyof ReturnType<typeof toComparableTool>,
  value: unknown,
  rawValue: unknown,
) {
  if (value == null || value === '') return 'Empty';
  if (Array.isArray(value)) {
    return value.length ? value.join(', ') : 'Empty';
  }
  if (key === 'cost') {
    return `$${formatCost(typeof value === 'number' ? value : Number(value))}`;
  }
  if (key === 'vendor') {
    return formatComparableEntityName(
      rawValue as { _id: string; name?: string } | string | undefined | null,
      vendorStore.vendors,
    );
  }
  if (key === 'supplier') {
    return formatComparableEntityName(
      rawValue as { _id: string; name?: string } | string | undefined | null,
      supplierStore.suppliers,
    );
  }
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return String(value);
}

function getToolFieldsBlockingSave() {
  const blocked = new Map<keyof ReturnType<typeof toComparableTool>, string>();

  if (!tool.value.description?.trim()) blocked.set('description', REQUIRED_MESSAGE);
  if (!tool.value.item?.trim()) blocked.set('item', REQUIRED_MESSAGE);
  if (
    tool.value.item &&
    barcodeEntries.value.some((scanCode) => scanCode === normalizeScanCode(tool.value.item))
  ) {
    blocked.set('barcodeEntries', 'Not needed if the same as Product Number');
  }
  if (itemUniqueError.value) blocked.set('item', itemUniqueError.value);
  if (barcodeUniqueError.value) blocked.set('barcodeEntries', barcodeUniqueError.value);

  return blocked;
}

function getChangedToolFields() {
  const blockedFields = getToolFieldsBlockingSave();

  return Object.entries(comparableFieldLabels)
    .filter(([key]) => {
      const fieldKey = key as keyof ReturnType<typeof toComparableTool>;
      return !isEqual(comparableTool.value[fieldKey], comparableOriginalTool.value[fieldKey]);
    })
    .map(([key, label]) => {
      const fieldKey = key as keyof ReturnType<typeof toComparableTool>;
      const currentValue =
        fieldKey === 'barcodeEntries' ? barcodeEntries.value : tool.value[fieldKey as keyof Tool];
      return {
        label,
        blockReason: blockedFields.get(fieldKey),
        value: formatChangedFieldValue(fieldKey, comparableTool.value[fieldKey], currentValue),
      };
    });
}

const toolIsAltered = computed<boolean>(() => {
  return (
    !isEqual(comparableTool.value, comparableOriginalTool.value) || Boolean(draftToolImage.value)
  );
});
const changedToolFields = computed<Array<{ label: string; value: string; blockReason?: string }>>(
  () => getChangedToolFields(),
);
const hasRequiredToolFields = computed<boolean>(() => {
  return Boolean(tool.value.description?.trim() && tool.value.item?.trim());
});
const hasUniqueFieldErrors = computed<boolean>(() => {
  return Boolean(itemUniqueError.value || barcodeUniqueError.value);
});
const isCheckingUniqueFields = computed<boolean>(() => {
  return checkingItemUnique.value || checkingBarcodeUnique.value;
});
const canSaveTool = computed<boolean>(() => {
  return (
    toolIsAltered.value &&
    valid.value &&
    hasRequiredToolFields.value &&
    !hasUniqueFieldErrors.value &&
    !isCheckingUniqueFields.value
  );
});

function shouldBlockNavigation(to: { name?: unknown; params: Record<string, unknown> }) {
  if (skipUnsavedChangesGuard.value) {
    skipUnsavedChangesGuard.value = false;
    return false;
  }

  if (!toolIsAltered.value) return false;

  const currentRoute = router.currentRoute.value;
  const currentId = String(currentRoute.params.id ?? '');
  const nextId = String(to.params.id ?? '');

  return to.name !== currentRoute.name || nextId !== currentId;
}

function queuePendingNavigation(target: string) {
  pendingNavigationTarget.value = target;
  leaveDialogVisible.value = true;
}

onBeforeRouteLeave((to) => {
  if (!shouldBlockNavigation(to)) return true;

  queuePendingNavigation(to.fullPath);
  return false;
});

onBeforeRouteUpdate((to) => {
  if (!shouldBlockNavigation(to)) return true;

  queuePendingNavigation(to.fullPath);
  return false;
});

const rules = {
  required: (val) => {
    if (typeof val === 'string') {
      return val.trim().length > 0 || REQUIRED_MESSAGE;
    }
    return !!val || REQUIRED_MESSAGE;
  },
  barcodeEntries: (val) => {
    if (!tool.value.item) return true;
    const item = normalizeScanCode(tool.value.item);
    const scanCodes = Array.isArray(val) ? val : [];
    return (
      !scanCodes.some((scanCode) => normalizeScanCode(scanCode) === item) ||
      'Not needed if the same as Product Number'
    );
  },
  uniqueItem: (val) => {
    if (!tool.value.item) return true;
    return !itemUniqueError.value || itemUniqueError.value;
  },
  uniqueBarcodes: (val) => {
    if (!Array.isArray(val) || !val.length) return true;
    return !barcodeUniqueError.value || barcodeUniqueError.value;
  },
} satisfies Rules;

watch(
  () => barcodeEntries.value,
  () => {
    barcodeUniqueError.value = '';
  },
);

function normalizeScanCode(value: string | undefined | null) {
  return value?.trim() || '';
}

function formatDecimalInput(value: number | undefined) {
  return value === undefined ? '' : String(value);
}

function getDecimalInputRef(field: DecimalFieldKey) {
  return field === 'cuttingDia' ? cuttingDiaInput : fluteLengthInput;
}

function syncDecimalInputs() {
  cuttingDiaInput.value = formatDecimalInput(tool.value.cuttingDia);
  fluteLengthInput.value = formatDecimalInput(tool.value.fluteLength);
}

function updateDecimalField(field: DecimalFieldKey, value: string | null) {
  const nextValue = value ?? '';
  const inputRef = getDecimalInputRef(field);
  inputRef.value = nextValue;

  if (nextValue.trim() === '') {
    tool.value[field] = undefined;
    return;
  }

  const parsedValue = Number(nextValue);
  if (Number.isNaN(parsedValue)) {
    return;
  }

  tool.value[field] = parsedValue;
}

function normalizeDecimalField(field: DecimalFieldKey) {
  const inputRef = getDecimalInputRef(field);
  const normalizedValue = inputRef.value.trim();

  if (!normalizedValue) {
    inputRef.value = '';
    tool.value[field] = undefined;
    return;
  }

  const parsedValue = Number(normalizedValue);
  if (Number.isNaN(parsedValue)) {
    inputRef.value = formatDecimalInput(tool.value[field]);
    return;
  }

  tool.value[field] = parsedValue;
  inputRef.value = String(parsedValue);
}

function matchesCurrentTool(candidate: Tool) {
  return Boolean(tool.value._id && candidate._id === tool.value._id);
}

async function validateUniqueScanCode(
  scanCode: string | undefined,
  setChecking: { value: boolean },
  setError: { value: string },
  duplicateMessage: string,
) {
  const normalizedScanCode = normalizeScanCode(scanCode);
  setError.value = '';

  if (!normalizedScanCode) return;

  setChecking.value = true;
  try {
    const { data } = await axios.get<Tool>(`/tools/info/${encodeURIComponent(normalizedScanCode)}`);
    if (!matchesCurrentTool(data)) {
      setError.value = duplicateMessage;
    }
  } catch (error) {
    const status =
      error && typeof error === 'object' && 'response' in error
        ? (error as { response?: { status?: number } }).response?.status
        : undefined;
    if (status !== 404) {
      setError.value = 'Unable to verify uniqueness';
    }
  } finally {
    setChecking.value = false;
  }
}

async function checkItemUnique() {
  await validateUniqueScanCode(
    tool.value.item,
    checkingItemUnique,
    itemUniqueError,
    'Product Number already exists',
  );
}

async function checkBarcodeUnique() {
  const scanCodes = barcodeEntries.value;
  if (!scanCodes.length) {
    barcodeUniqueError.value = '';
    return;
  }

  for (const scanCode of scanCodes) {
    if (scanCode === normalizeScanCode(tool.value.item)) {
      barcodeUniqueError.value = '';
      return;
    }

    await validateUniqueScanCode(
      scanCode,
      checkingBarcodeUnique,
      barcodeUniqueError,
      'Barcode already exists',
    );
    if (barcodeUniqueError.value) return;
  }
}
/* GENERAL TAB LOGIC */

const coatings = computed(() => {
  if (!tool.value.vendor) return [];
  const id = typeof tool.value.vendor === 'string' ? tool.value.vendor : tool.value.vendor?._id;
  const vendor = vendorStore.vendors.find((x) => x._id === id);
  if (!vendor) return [];
  return vendor.coatings;
});

function buildPrintItemBody() {
  const identifier = barcodeEntries.value[0] || tool.value.item;
  const description = tool.value.description;
  const entity = typeof tool.value.vendor === 'string' ? '' : tool.value.vendor?.name || 'Unknown';
  const loc = tool.value.location;
  const pos = tool.value.position;
  const imageUrl = tool.value.img?.trim()
    ? new URL(tool.value.img, window.location.origin).toString()
    : undefined;

  const missingFields = [
    !identifier ? 'product number or barcode' : '',
    !description ? 'description' : '',
    !entity ? 'vendor' : '',
    !loc ? 'location' : '',
    !pos ? 'position' : '',
  ].filter(Boolean);

  if (missingFields.length) {
    toastError(`Cannot print item label.\nMissing: ${missingFields.join(', ')}.`);
    return null;
  }

  const normalizedIdentifier = String(identifier);
  const normalizedDescription = String(description);
  const normalizedEntity = String(entity);
  const normalizedLoc = String(loc);
  const normalizedPos = String(pos);

  return {
    identifier: normalizedIdentifier,
    description: normalizedDescription,
    entity: normalizedEntity,
    loc: normalizedLoc,
    pos: normalizedPos,
    qrText: normalizedIdentifier,
    imageUrl,
  } satisfies PrintItemBody;
}

function printItem() {
  const body = buildPrintItemBody();
  if (!body) return;

  printer.printItem(body);
}

function requestPrintItem() {
  const body = buildPrintItemBody();
  if (!body) return;

  if (body.imageUrl) {
    printItem();
    return;
  }

  printWithoutImageDialog.value = {
    visible: true,
    message: `Print ${body.identifier} without an image?`,
  };
}

function confirmPrintWithoutImage() {
  printWithoutImageDialog.value.visible = false;
  printItem();
}

async function copyItem(item: string | undefined) {
  const normalizedItem = normalizeScanCode(item);
  if (!normalizedItem) return;

  try {
    await navigator.clipboard.writeText(normalizedItem);
    toastSuccess('Copied to clipboard');
  } catch {
    toastError('Unable to copy to clipboard');
  }
}

/* STOCK TAB LOGIC */

/** At or below the minimum and not yet on order: the same test as the reorder email. */
const lowStockLabel = computed(() => {
  const { stock, reorderThreshold, onOrder } = tool.value;
  if (onOrder || !reorderThreshold || stock > reorderThreshold) return '';
  const word = stock < reorderThreshold ? 'Below' : 'At';
  return `${word} min (${stock} of ${reorderThreshold})`;
});

const lowStockTitle = computed(() =>
  tool.value.autoReorder
    ? 'Stock is at or below the minimum: on the reorder email'
    : 'Stock is at or below the minimum. Auto Reorder is off, so it is not on the reorder email.',
);

const formattedOrderedOn = computed(() => {
  if (!tool.value.orderedOn || !tool.value.onOrder) return 'On Order';
  const time = DateTime.fromISO(tool.value.orderedOn);
  return `On Order: ${time.toLocaleString()}`;
});

function gotoLocation() {
  if (!tool.value.location || !tool.value.position) return;
  router.push({ name: 'locations', query: { loc: tool.value.location, pos: tool.value.position } });
}

function printLocation() {
  const loc = tool.value.location;
  const pos = tool.value.position;
  if (!loc || !pos) return;
  printer.printLocation({ loc, pos });
}

const manualOrderDialog = ref(false);
const manualOrderAmount = ref<number>(1);
const manualOrderSaving = ref(false);
// The reorder report and email only include tools with an item, vendor and supplier
const manualOrderEnabled = computed(() => {
  return Boolean(tool.value._id && tool.value.item && tool.value.vendor && tool.value.supplier);
});
const isValidManualOrderAmount = computed(() => {
  return Number.isInteger(manualOrderAmount.value) && manualOrderAmount.value > 0;
});

watch(manualOrderDialog, (open) => {
  if (open) manualOrderAmount.value = tool.value.manualOrderQty || tool.value.reorderQty || 1;
});

// Saves the tool (including any other pending edits) with the manual order qty applied
async function saveManualOrderQty(qty: number) {
  const previous = { manualOrderQty: tool.value.manualOrderQty, onOrder: tool.value.onOrder };
  tool.value.manualOrderQty = qty;
  // A new manual order needs to be ordered, so it should show as un-ordered on the report
  if (qty > 0) tool.value.onOrder = false;

  const saved = await persistTool();
  if (!saved) Object.assign(tool.value, previous);
  return saved;
}

async function addManualOrder() {
  if (!isValidManualOrderAmount.value || manualOrderSaving.value) return;
  manualOrderSaving.value = true;
  const saved = await saveManualOrderQty(manualOrderAmount.value);
  manualOrderSaving.value = false;
  if (saved) closeManualOrderDialog();
}

async function cancelManualOrder() {
  await saveManualOrderQty(0);
}

function closeManualOrderDialog() {
  manualOrderDialog.value = false;
}

/* TECHNICAL TAB LOGIC */

const fluteText = computed(() => {
  return category.value === 'milling' ? 'Flutes' : 'Cutting Edges';
});

const types = computed<readonly string[]>(() => {
  return toolCategoryStore.getTypes(tool.value.category || category.value);
});

const showMillingOpts = computed<boolean>(() => {
  if (tool.value.category) {
    return tool.value.category === 'milling';
  }
  return category.value === 'milling';
});
</script>

<style scoped>
.container {
  height: 200px;
  position: relative;
}
.title {
  width: 100%;
  border-bottom: 1px solid #d8d8d8;
}
.tool-img {
  max-width: 400px;
  max-height: 100px;
  object-fit: contain;
}
.tool-img-wrapper {
  position: relative;
  display: inline-flex;
  align-items: flex-start;
}
.tool-img-fallback {
  width: 100px;
  max-width: 100px;
  min-height: 100px;
  margin: 4px 0;
  border-radius: 8px;
}

.stock {
  font-weight: bolder;
  font-size: 3em;
  line-height: 0.8;
}
.location {
  font-size: 0.8em;
}
.loading {
  height: 100%;
}
.tool-status-chip + .tool-status-chip {
  margin-top: 8px;
}
.v-window-item {
  padding: 0 1rem 1rem 1rem;
}
</style>
