<template>
  <v-row v-if="hasSubComponents">
    <v-col cols="12">
      <v-card variant="outlined">
        <v-card-title class="text-body-large">Sub-Component Material Summary</v-card-title>
        <v-card-text>
          <div class="text-body-medium text-medium-emphasis mb-4">
            Material cost for this assembly is derived from its attached sub-components.
          </div>
          <v-table class="rounded bg-transparent" density="compact">
            <tbody>
              <tr v-for="component in subComponentMaterialRows" :key="component._id">
                <td class="text-body-medium assembly-row-1">
                  <div class="sub-component-line">
                    <span class="sub-component-name-block">
                      <span class="sub-component-name-row">
                        <span class="sub-component-name">{{ component.part }}</span>
                        <v-btn
                          color="primary"
                          density="comfortable"
                          icon="mdi-open-in-app"
                          size="x-small"
                          variant="text"
                          @click="openSubComponent(component.partId)"
                        />
                      </span>
                      <span class="sub-component-description text-medium-emphasis">
                        {{ component.description }}
                      </span>
                    </span>
                    <span class="sub-component-meta">
                      <span class="text-medium-emphasis">
                        {{ component.materialDescription }}
                      </span>
                      <span class="sub-component-separator">-</span>
                      <span v-if="component.isPiece" class="text-medium-emphasis">
                        {{ component.piecesPerPart }}
                        pc
                      </span>
                      <span v-else class="text-medium-emphasis">
                        @ {{ formatDimension(component.materialLength) }}"
                      </span>
                      <span class="text-medium-emphasis">x</span>
                      <v-chip class="sub-component-qty-text" density="compact" variant="tonal"
                        >Qty {{ component.entry.qty }}</v-chip
                      >
                    </span>
                  </div>
                </td>
                <td class="text-right">
                  <div class="cost-cell">
                    <v-chip
                      :color="component.customerSuppliedMaterial ? 'info' : 'success'"
                      density="compact"
                      variant="tonal"
                    >
                      ${{ formatCost(component.materialSubtotal) }}
                    </v-chip>
                    <div class="text-body-small text-medium-emphasis cost-subtotal">
                      ${{ formatCost(component.materialCost) }}
                      / part
                    </div>
                  </div>
                </td>
              </tr>
            </tbody>
          </v-table>
        </v-card-text>
        <v-divider />
        <v-card-text class="py-3">
          <div class="d-flex align-center justify-space-between flex-wrap ga-3">
            <div class="text-body-medium text-medium-emphasis">
              {{ subComponentMaterialRows.length }}
              sub-component{{ subComponentMaterialRows.length === 1 ? '' : 's' }}
            </div>
            <v-chip class="font-weight-bold yield-chip" color="success" variant="elevated">
              ${{ formatCost(partMaterialCost) }}
              / assembly
            </v-chip>
          </div>
        </v-card-text>
      </v-card>
    </v-col>
  </v-row>
  <v-row v-else>
    <v-col cols="6">
      <v-card class="mb-4" variant="outlined">
        <v-card-text>
          <v-row>
            <v-col cols="12">
              <v-autocomplete
                v-model="part.material"
                clearable
                hide-details
                item-title="description"
                item-value="_id"
                :items="sortedMaterials"
                label="Material"
                @update:model-value="assignMaterial"
              >
                <template #append-inner>
                  <v-btn
                    v-if="selectedMaterialId"
                    color="primary"
                    density="comfortable"
                    icon="mdi-open-in-app"
                    size="x-small"
                    variant="text"
                    @click.prevent="openSelectedMaterial"
                  />
                </template>
              </v-autocomplete>
            </v-col>
          </v-row>
          <v-row>
            <v-col cols="6">
              <v-checkbox
                v-model="part.customerSuppliedMaterial"
                class="mb-4 customer-supplied-checkbox"
                density="compact"
                hide-details
                label="Material is customer supplied"
              />
              <template v-if="!isPiece">
                <v-radio-group v-model="part.materialCutType" hide-details inline label="Cut Type">
                  <v-radio label="Blanks" value="blanks" />
                  <v-radio label="Bars" value="bars" />
                </v-radio-group>
                <div>
                  <v-btn
                    v-if="part.materialCutType === 'bars'"
                    class="mt-1 px-0 text-body-small swiss-defaults-btn"
                    color="primary"
                    size="x-small"
                    variant="text"
                    @click="setMaterialDefaults('lathe')"
                  >
                    Lathe defaults
                  </v-btn>
                  <v-btn
                    v-if="part.materialCutType === 'bars'"
                    class="mt-1 px-0 ml-4 text-body-small swiss-defaults-btn"
                    color="primary"
                    size="x-small"
                    variant="text"
                    @click="setMaterialDefaults('2from1')"
                  >
                    2 from 1
                  </v-btn>
                </div>
                <div>
                  <v-btn
                    v-if="part.materialCutType === 'bars'"
                    class="mt-1 px-0 text-body-small swiss-defaults-btn"
                    color="primary"
                    size="x-small"
                    variant="text"
                    @click="setMaterialDefaults('swiss')"
                  >
                    Swiss defaults
                  </v-btn>
                </div>
              </template>
            </v-col>
            <v-col v-if="isPiece" cols="6">
              <v-text-field
                v-model.number="part.blanksPerPart"
                hint="Pieces consumed per finished part"
                label="Pieces per part"
                min="1"
                :rules="[blanksPerPartRule]"
                type="number"
                @keydown="onlyAllowNumeric($event)"
              />
            </v-col>
            <v-col v-else cols="6">
              <v-text-field
                v-model.number="part.materialLength"
                :hint="materialUsageMessage"
                :label="materialUsageLabel"
                min="0"
                :rules="[partLengthRule]"
                type="number"
                @keydown="onlyAllowNumeric($event)"
              >
                <template v-if="part.materialCutType === 'bars'" #append-inner>
                  <v-tooltip text="Add 0.175 in cutoff">
                    <template #activator="{ props: tooltipProps }">
                      <v-btn
                        v-bind="tooltipProps"
                        class="add-cutoff-btn"
                        color="primary"
                        density="compact"
                        icon="mdi-plus"
                        size="x-small"
                        variant="text"
                        @click="addCutoff"
                      />
                    </template>
                  </v-tooltip>
                </template>
              </v-text-field>
            </v-col>
          </v-row>
          <v-row>
            <template v-if="part.materialCutType === 'bars' && !isPiece">
              <v-col cols="6">
                <v-text-field
                  v-model.number="part.barLength"
                  label="Cut Bar Length (in)"
                  min="0"
                  :rules="[cutBarLengthRule]"
                  type="number"
                  @keydown="onlyAllowNumeric($event)"
                />
              </v-col>
              <v-col cols="6">
                <v-text-field
                  v-model.number="part.remnantLength"
                  label="Remnant Length (in)"
                  min="0"
                  :rules="[remnantLengthRule]"
                  type="number"
                  @keydown="onlyAllowNumeric($event)"
                />
              </v-col>
            </template>
          </v-row>
          <div
            v-if="part.materialCutType !== 'bars' && !isPiece"
            class="misc-material-settings mt-2"
          >
            <v-divider class="mb-2" />
            <button
              class="misc-material-settings__toggle"
              type="button"
              @click="miscMaterialSettingsOpen = !miscMaterialSettingsOpen"
            >
              <span class="text-body-small font-weight-medium">Misc</span>
              <v-icon
                :icon="miscMaterialSettingsOpen ? 'mdi-chevron-up' : 'mdi-chevron-down'"
                size="small"
              />
            </button>
            <v-expand-transition>
              <div v-if="miscMaterialSettingsOpen" class="misc-material-settings__body">
                <v-text-field
                  v-model.number="part.blanksPerPart"
                  hide-details="auto"
                  label="Blanks per part"
                  min="1"
                  :rules="[blanksPerPartRule]"
                  type="number"
                  @keydown="onlyAllowNumeric($event)"
                />
              </div>
            </v-expand-transition>
          </div>
        </v-card-text>
      </v-card>
    </v-col>

    <v-col cols="6">
      <v-card color="blue-grey" variant="tonal">
        <v-card-title class="text-title-small pa-3 pb-2"> Yield Summary </v-card-title>
        <v-card-text>
          <v-table v-if="isPiece" class="rounded bg-transparent" density="compact">
            <tbody>
              <tr>
                <td class="text-medium-emphasis text-body-small row-1">Material</td>
                <td class="text-body-medium">{{ selectedMaterial?.description }}</td>
                <td class="text-right">
                  <v-chip class="yield-chip" color="success" size="small" variant="elevated">
                    {{ effectiveBlanksPerPart }}
                    {{ effectiveBlanksPerPart === 1 ? 'piece' : 'pieces' }}
                    / part
                  </v-chip>
                </td>
              </tr>
            </tbody>
          </v-table>
          <v-table
            v-else-if="part.materialCutType !== 'bars'"
            class="rounded bg-transparent"
            density="compact"
          >
            <tbody>
              <tr>
                <td class="text-medium-emphasis text-body-small row-1">Full Bar</td>
                <td class="text-body-medium">
                  {{ formatDimension(partsPerBarDetails.fullBarLength) }}" ÷
                  {{ formatDimension(partsPerBarDetails.materialLength) }}"
                </td>
                <td class="text-right">
                  <v-chip class="yield-chip" color="success" size="small" variant="elevated">
                    {{ partsPerBarDetails.totalParts }}
                    parts / bar
                  </v-chip>
                </td>
              </tr>
              <tr>
                <td class="text-medium-emphasis text-body-small row-1">Waste</td>
                <td class="text-body-medium">
                  {{ formatDimension(partsPerBarDetails.fullBarLength) }}" − ({{
                    partsPerBarDetails.totalParts
                  }}
                  × {{ formatDimension(partsPerBarDetails.materialLength) }}") =
                  {{ formatDimension(wasteDetails.wasteLength) }}"
                </td>
                <td class="text-right">
                  <v-chip color="warning" size="small" variant="tonal"
                    >${{ formatCost(wasteDetails.wasteCost) }}</v-chip
                  >
                </td>
              </tr>
            </tbody>
          </v-table>
          <v-table v-else class="rounded bg-transparent" density="compact">
            <tbody>
              <tr>
                <td class="text-medium-emphasis text-body-small row-1">Full Bar</td>
                <td class="text-body-medium">
                  {{ formatDimension(partsPerBarDetails.fullBarLength) }}" ÷
                  {{ formatDimension(partsPerBarDetails.barLength) }}"
                </td>
                <td class="text-right">
                  <v-chip color="primary" size="small" variant="tonal">
                    {{ partsPerBarDetails.subBars }}
                    cut bars
                  </v-chip>
                </td>
              </tr>
              <tr>
                <td class="text-medium-emphasis text-body-small row-1">Cut Bar</td>
                <td class="text-body-medium">
                  {{ formatDimension(partsPerBarDetails.barLength) }}" −
                  {{ formatDimension(partsPerBarDetails.remnantLength) }}" =
                  {{ formatDimension(partsPerBarDetails.usablePerSubBar) }}" usable
                </td>
                <td class="text-right">
                  <v-chip color="primary" size="small" variant="tonal">
                    {{ partsPerBarDetails.partsPerSubBar }}
                    parts / cut bar
                  </v-chip>
                </td>
              </tr>
              <tr>
                <td class="text-medium-emphasis text-body-small row-1">Remainder</td>
                <td class="text-body-medium">
                  {{ formatDimension(partsPerBarDetails.remainderLength) }}" −
                  {{ formatDimension(partsPerBarDetails.remnantLength) }}" =
                  {{ formatDimension(partsPerBarDetails.usableRemainder) }}" usable
                </td>
                <td class="text-right">
                  <v-chip color="primary" size="small" variant="tonal">
                    {{ partsPerBarDetails.remainderParts }}
                    parts / remainder
                  </v-chip>
                </td>
              </tr>
              <tr>
                <td class="text-medium-emphasis text-body-small font-weight-bold">Total</td>
                <td class="text-body-medium">
                  ({{ partsPerBarDetails.subBars }}
                  × {{ partsPerBarDetails.partsPerSubBar }}) +
                  {{ partsPerBarDetails.remainderParts }}
                </td>
                <td class="text-right">
                  <v-chip class="yield-chip" color="success" size="small" variant="elevated">
                    {{ partsPerBarDetails.totalParts }}
                    parts / bar
                  </v-chip>
                </td>
              </tr>
              <tr>
                <td class="text-medium-emphasis text-body-small row-1">Waste</td>
                <td class="text-body-medium">
                  {{ formatDimension(partsPerBarDetails.fullBarLength) }}" − ({{
                    partsPerBarDetails.totalParts
                  }}
                  × {{ formatDimension(partsPerBarDetails.materialLength) }}") =
                  {{ formatDimension(wasteDetails.wasteLength) }}"
                </td>
                <td class="text-right">
                  <v-chip color="warning" size="small" variant="tonal">
                    ${{ formatCost(wasteDetails.wasteCost) }}
                  </v-chip>
                </td>
              </tr>
            </tbody>
          </v-table>
        </v-card-text>
        <v-divider />
        <v-card-text class="py-2">
          <div
            v-if="part.customerSuppliedMaterial"
            class="text-medium-emphasis text-body-small mb-2 d-flex align-center ga-2"
          >
            <v-chip color="info" size="small" variant="tonal">Customer Supplied</v-chip>
            Material cost excluded from part cost summary.
          </div>
          <v-table class="rounded bg-transparent" density="compact">
            <tbody>
              <tr>
                <td class="text-medium-emphasis text-body-medium row-1">Material Cost:</td>
                <td class="text-body-medium">
                  <div v-if="isPiece" class="d-flex align-center ga-2">
                    <v-chip color="accent" variant="tonal"
                      >${{ formatCost(billableMaterialCost) }}
                      / piece</v-chip
                    >
                    <span class="text-medium-emphasis">×</span>
                    <v-chip variant="outlined">{{ effectiveBlanksPerPart }} pieces / part</v-chip>
                  </div>
                  <div v-else class="d-flex align-center ga-2">
                    <v-chip color="accent" variant="tonal"
                      >${{ formatCost(billableMaterialCost) }}</v-chip
                    >
                    <span class="text-medium-emphasis">÷</span>
                    <v-chip variant="outlined">{{ partsPerBar }} blanks</v-chip>
                    <template v-if="effectiveBlanksPerPart > 1">
                      <span class="text-medium-emphasis">×</span>
                      <v-chip variant="outlined">{{ effectiveBlanksPerPart }} blanks / part</v-chip>
                    </template>
                  </div>
                </td>
                <td class="text-right">
                  <v-chip class="font-weight-bold yield-chip" color="success" variant="elevated"
                    >${{ formatCost(partMaterialCost) }}
                    / part</v-chip
                  >
                </td>
              </tr>
            </tbody>
          </v-table>
        </v-card-text>
      </v-card>
    </v-col>
  </v-row>
</template>

<script setup lang="ts">
import { isPieceMaterial } from '@repo/utilities/materials';
import { computed, ref, watch } from 'vue';
import {
  calculateAssemblyMaterialCost,
  calculatePartMaterialCost,
  calculatePartsPerBar,
  formatCost,
  onlyAllowNumeric,
} from '@/plugins/utils';
import router from '@/router';
import { useMaterialsStore } from '@/stores/materials_store';
import { usePartStore } from '@/stores/parts_store';

interface Props {
  part: Part;
  subComponents?: Array<{
    key: string;
    entry: PartSubComponent;
    part: Part;
  }>;
}

const props = defineProps<Props>();
const emit = defineEmits<(e: 'update:partMaterialCost', value: number) => void>();
const materialsStore = useMaterialsStore();
const partStore = usePartStore();
const miscMaterialSettingsOpen = ref(false);

function formatDimension(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return '';
  return parseFloat(Number(value).toFixed(2)).toString();
}

const hasSubComponents = computed(() => (props.subComponents || []).length > 0);
const subComponentById = computed(() => {
  return new Map(partStore.parts.map((component) => [component._id, component]));
});

function shouldSeedLatheDefaults() {
  const barLength = Number(props.part.barLength) || 0;
  const remnantLength = Number(props.part.remnantLength) || 0;
  return barLength === 0 && remnantLength === 0;
}

function applyInitialBarsDefaults() {
  if (props.part.materialCutType !== 'bars') return;
  if (!shouldSeedLatheDefaults()) return;
  setMaterialDefaults('lathe');
}

function resolveMaterial(material: Part['material']) {
  if (!material) return null;
  if (typeof material !== 'string') return material;
  return materialsStore.materials.find((candidate) => candidate._id === material) || null;
}

function resolvePart(partId: string) {
  return subComponentById.value.get(partId);
}

const subComponentMaterialRows = computed(() => {
  return (props.subComponents || []).map((subComponent) => {
    const material = resolveMaterial(subComponent.part.material);
    const materialCost = calculateAssemblyMaterialCost(
      subComponent.part,
      resolvePart,
      resolveMaterial,
    );

    return {
      _id: subComponent.key,
      partId: subComponent.part._id,
      entry: subComponent.entry,
      part: subComponent.part.part,
      description: subComponent.part.description,
      customerSuppliedMaterial: Boolean(subComponent.part.customerSuppliedMaterial),
      materialDescription: material?.description || 'No material set',
      isPiece: isPieceMaterial(material),
      piecesPerPart: Math.max(1, Number(subComponent.part.blanksPerPart) || 1),
      materialLength: Number(subComponent.part.materialLength) || 0,
      materialCost,
      materialSubtotal: materialCost * Math.max(1, Number(subComponent.entry.qty) || 1),
    };
  });
});

const selectedMaterial = computed(() => resolveMaterial(props.part.material));
const isPiece = computed(() => isPieceMaterial(selectedMaterial.value));

const selectedMaterialLength = computed(() => {
  return selectedMaterial.value?.length || 0;
});

const effectiveBlanksPerPart = computed(() => {
  return Math.max(1, Number(props.part.blanksPerPart) || 1);
});

const selectedMaterialId = computed(() => {
  if (!props.part.material) return '';
  return typeof props.part.material === 'string' ? props.part.material : props.part.material._id;
});

const partsPerBarDetails = computed(() => {
  const cutType = props.part.materialCutType || 'blanks';
  const fullBarLength = Number(selectedMaterialLength.value) || 0;
  const materialLength = Number(props.part.materialLength) || 0;

  if (!fullBarLength || !materialLength) {
    return {
      cutType,
      fullBarLength,
      materialLength,
      barLength: Number(props.part.barLength) || 0,
      remnantLength: Number(props.part.remnantLength) || 0,
      subBars: 0,
      usablePerSubBar: 0,
      partsPerSubBar: 0,
      remainderLength: 0,
      usableRemainder: 0,
      remainderParts: 0,
      totalParts: 0,
    };
  }

  if (cutType !== 'bars') {
    return {
      cutType,
      fullBarLength,
      materialLength,
      barLength: 0,
      remnantLength: 0,
      subBars: 0,
      usablePerSubBar: 0,
      partsPerSubBar: 0,
      remainderLength: 0,
      usableRemainder: 0,
      remainderParts: 0,
      totalParts: calculatePartsPerBar(props.part, fullBarLength),
    };
  }

  const barLength = Number(props.part.barLength) || 0;
  const remnantLength = Number(props.part.remnantLength) || 0;
  if (!barLength || barLength <= remnantLength) {
    return {
      cutType,
      fullBarLength,
      materialLength,
      barLength,
      remnantLength,
      subBars: 0,
      usablePerSubBar: 0,
      partsPerSubBar: 0,
      remainderLength: 0,
      usableRemainder: 0,
      remainderParts: 0,
      totalParts: 0,
    };
  }

  const subBars = Math.floor(fullBarLength / barLength);
  const remainderLength = fullBarLength % barLength;
  const usablePerSubBar = barLength - remnantLength;
  const partsPerSubBar = Math.floor(usablePerSubBar / materialLength);
  const usableRemainder = Math.max(remainderLength - remnantLength, 0);
  const remainderParts = Math.floor(usableRemainder / materialLength);

  return {
    cutType,
    fullBarLength,
    materialLength,
    barLength,
    remnantLength,
    subBars,
    usablePerSubBar,
    partsPerSubBar,
    remainderLength,
    usableRemainder,
    remainderParts,
    totalParts: calculatePartsPerBar(props.part, fullBarLength),
  };
});

const partsPerBar = computed(() => {
  return partsPerBarDetails.value.totalParts;
});

const wasteDetails = computed(() => {
  const d = partsPerBarDetails.value;
  if (!d.fullBarLength) return { wasteLength: 0, wasteCost: 0 };
  const wasteLength = Math.round((d.fullBarLength - d.totalParts * d.materialLength) * 1000) / 1000;
  const wasteCost =
    billableMaterialCost.value > 0
      ? Math.round((wasteLength / d.fullBarLength) * billableMaterialCost.value * 100) / 100
      : 0;
  return { wasteLength, wasteCost };
});

function assignMaterial() {
  const material = resolveMaterial(props.part.material);
  if (!material) return;
  props.part.material = material;
  applyInitialBarsDefaults();
}

const materialCost = computed(() => {
  const material = selectedMaterial.value;
  if (!material) return 0;
  if (isPieceMaterial(material)) return material.costPerPiece || 0;
  const feet = (material.length || 0) / 12;
  return feet * (material.costPerFoot || 0);
});

const billableMaterialCost = computed(() => {
  return props.part.customerSuppliedMaterial ? 0 : materialCost.value;
});

const partMaterialCost = computed(() => {
  if (hasSubComponents.value) {
    return subComponentMaterialRows.value.reduce(
      (total, component) => total + component.materialSubtotal,
      0,
    );
  }

  return calculateAssemblyMaterialCost(props.part, resolvePart, resolveMaterial);
});

watch(
  partMaterialCost,
  (value) => {
    emit('update:partMaterialCost', value);
  },
  { immediate: true },
);

watch(
  () => props.part.materialCutType,
  () => {
    if (props.part.materialCutType !== 'bars' && !props.part.blanksPerPart) {
      props.part.blanksPerPart = 1;
    }
    applyInitialBarsDefaults();
  },
  { immediate: true },
);

const blanksPerPartRule = (val: string) => {
  return Math.max(1, Number(val) || 0) >= 1 || 'Blanks per part must be at least 1';
};

const sortedMaterials = computed(() => {
  return materialsStore.materials.slice().sort((a, b) => {
    if (a.description < b.description) return -1;
    if (a.description > b.description) return 1;
    return 0;
  });
});

const partLengthRule = (val: string) => {
  if (isPiece.value) return true;
  const partLength = Number(val) || 0;
  const totalBarLength = Number(selectedMaterialLength.value) || 0;
  return partLength <= totalBarLength || 'Length per part cannot exceed total bar length';
};

const cutBarLengthRule = (val: string) => {
  if (props.part.materialCutType !== 'bars') return true;
  const cutBarLength = Number(val) || 0;
  const totalBarLength = Number(selectedMaterialLength.value) || 0;
  if (!cutBarLength || !totalBarLength) return true;
  return cutBarLength <= totalBarLength || 'Cut bar length cannot exceed total bar length';
};

const remnantLengthRule = (val: string) => {
  if (props.part.materialCutType !== 'bars') return true;
  const remnantLength = Number(val) || 0;
  const cutBarLength = Number(props.part.barLength) || 0;
  if (!cutBarLength) return true;
  return remnantLength <= cutBarLength || 'Remnant length cannot exceed cut bar length';
};

function setMaterialDefaults(type: 'lathe' | 'swiss' | '2from1') {
  if (type === 'lathe') {
    props.part.barLength = 36;
    props.part.remnantLength = 2;
  } else if (type === 'swiss') {
    props.part.barLength = resolveMaterial(props.part.material)?.length || 0;
    props.part.remnantLength = 12;
  } else if (type === '2from1') {
    props.part.barLength = ((props.part.materialLength || 0) + 0.1) * 2 + 0.15;
    props.part.remnantLength = 0;
  }
}

function addCutoff() {
  props.part.materialLength =
    Math.round(((Number(props.part.materialLength) || 0) + 0.175) * 1000) / 1000;
}

function openSelectedMaterial() {
  if (!selectedMaterialId.value) return;
  router.push({ name: 'materials', query: { id: selectedMaterialId.value } });
}

function openSubComponent(partId: string) {
  router.push({ name: 'viewPart', params: { id: partId } });
}

const materialUsageMessage = computed(() => {
  if (props.part.materialCutType === 'blanks') return `Blank cut length`;
  return 'Material usage per part with cutoff';
});

const materialUsageLabel = computed(() => {
  if (props.part.materialCutType === 'blanks') return `Length per blank (in)`;
  return 'Length per part (in)';
});
</script>

<style scoped>
.yield-chip {
  min-width: 120px;
  justify-content: center;
}

.assembly-row-1 {
  width: 100%;
  padding-right: 1rem;
}

.sub-component-line {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  line-height: 1.35;
}

.sub-component-name {
  font-weight: 500;
}

.sub-component-name-row {
  display: inline-flex;
  align-items: center;
  gap: 0.15rem;
}

.sub-component-name-block {
  display: flex;
  flex-direction: column;
  line-height: 1.2;
}

.sub-component-description {
  font-size: 0.9rem;
}

.sub-component-meta {
  margin-left: auto;
  margin-right: 0%;
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  text-align: right;
}

.sub-component-separator {
  color: rgba(var(--v-theme-on-surface), 0.38);
}

.sub-component-qty-text {
  color: rgb(var(--v-theme-primary));
}

.cost-cell {
  display: inline-flex;
  flex-direction: column;
  align-items: flex-end;
}

.cost-subtotal {
  white-space: nowrap;
}

.swiss-defaults-btn {
  position: relative;
  left: 16px;
}

.add-cutoff-btn {
  transform: translateY(7px);
}

.row-1 {
  width: 140px;
}

.customer-supplied-checkbox {
  margin-top: 12px;
}

.misc-material-settings {
  margin-top: 4px;
}

.misc-material-settings__toggle {
  align-items: center;
  background: transparent;
  border: 0;
  color: rgba(var(--v-theme-on-surface), 0.62);
  cursor: pointer;
  display: flex;
  justify-content: space-between;
  padding: 0;
  width: 100%;
}

.misc-material-settings__body {
  padding-top: 8px;
}
</style>
