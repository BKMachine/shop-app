<template>
  <div ref="materialsListContainer">
    <v-text-field
      v-model="search"
      clearable
      label="Search Materials"
      prepend-inner-icon="mdi-magnify"
      variant="outlined"
      @click:clear="search = ''"
    />
    <!-- One labelled row per filter, so neither group needs its own scrollbar in the narrow column. -->
    <div class="material-filters mb-2">
      <span class="material-filters__label">Shape</span>
      <v-btn-toggle v-model="typeFilter" class="material-filters__group" mandatory>
        <v-btn size="small" value="All">All</v-btn>
        <v-btn size="small" value="Flat">Flat</v-btn>
        <v-btn size="small" value="Round">Round</v-btn>
        <v-btn size="small" value="Piece">Piece</v-btn>
      </v-btn-toggle>
      <span class="material-filters__label">Form</span>
      <v-btn-toggle
        v-model="tubingFilter"
        class="material-filters__group"
        :disabled="typeFilter === 'Piece'"
        mandatory
      >
        <v-btn size="small" value="All">All</v-btn>
        <v-btn size="small" value="Tubing">Tubing</v-btn>
        <v-btn size="small" value="Bar">Bar</v-btn>
      </v-btn-toggle>
    </div>

    <v-list class="materials-list" density="compact" nav>
      <v-list-item
        v-for="material in sortedFilteredMaterials"
        :key="material._id"
        :active="material._id === selectedMaterialId"
        :class="['material-row', { 'material-row--selected': material._id === selectedMaterialId }]"
        :data-material-id="material._id"
        @click="emit('select', material)"
      >
        <v-list-item-title class="material-title">
          {{ formatMaterialTitle(material) }}
        </v-list-item-title>

        <v-list-item-subtitle class="material-subtitle">
          {{ formatMaterialSize(material) }}
        </v-list-item-subtitle>
      </v-list-item>
    </v-list>
  </div>
</template>

<script setup lang="ts">
import { isPieceMaterial } from '@repo/utilities/materials';
import { computed, nextTick, ref, watch } from 'vue';
import { formatCrossSectionDimension } from '@/plugins/utils';

const props = defineProps<{
  materials: Material[];
  selectedMaterialId?: string;
}>();

const emit = defineEmits<{
  select: [material: Material];
}>();

const materialsListContainer = ref<HTMLElement | null>(null);
const search = ref('');
const typeFilter = ref<'All' | 'Flat' | 'Round' | 'Piece'>('All');
const tubingFilter = ref<'All' | 'Tubing' | 'Bar'>('All');

const sortedFilteredMaterials = computed(() => {
  const q = search.value.trim().toLowerCase();

  return [...props.materials]
    .filter((material) => {
      if (
        q &&
        ![
          material.description,
          material.materialType,
          material.type,
          formatMaterialTitle(material),
          formatMaterialSize(material),
        ]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(q))
      ) {
        return false;
      }

      if (typeFilter.value !== 'All' && getListType(material) !== typeFilter.value) return false;

      if (tubingFilter.value !== 'All' && typeFilter.value !== 'Piece') {
        if (isPieceMaterial(material)) return false;
        const isTubing = !!material.wallThickness;
        if (tubingFilter.value === 'Tubing' && !isTubing) return false;
        if (tubingFilter.value === 'Bar' && isTubing) return false;
      }

      return true;
    })
    .sort((a, b) => compareMaterials(a, b));
});

watch(
  [() => props.selectedMaterialId, sortedFilteredMaterials],
  async ([selectedMaterialId]) => {
    if (!selectedMaterialId) return;

    await nextTick();

    const listElement = materialsListContainer.value?.querySelector<HTMLElement>('.materials-list');
    const selectedElement = materialsListContainer.value?.querySelector<HTMLElement>(
      `[data-material-id="${selectedMaterialId}"]`,
    );

    if (!listElement || !selectedElement) return;

    const targetTop =
      selectedElement.offsetTop - listElement.clientHeight / 2 + selectedElement.clientHeight / 2;

    listElement.scrollTo({
      top: Math.max(targetTop, 0),
      behavior: 'smooth',
    });
  },
  { immediate: true },
);

function getListType(material: Material): 'Flat' | 'Round' | 'Piece' | null {
  return isPieceMaterial(material) ? 'Piece' : material.type;
}

function formatMaterialTitle(material: Material): string {
  if (isPieceMaterial(material)) return material.description;
  const type = material.wallThickness ? 'Tubing' : 'Bar';
  return `${material.materialType} ${material.type} ${type}`;
}

function formatMaterialSize(material: Material): string {
  if (isPieceMaterial(material)) return material.supplier?.name ?? 'Piece';
  const unit = material.isMetric ? ' mm' : ' in';

  if (material.type === 'Flat') {
    const height = formatCrossSectionDimension(material.height, material.isMetric);
    const width = formatCrossSectionDimension(material.width, material.isMetric);
    const wall = material.wallThickness
      ? ` × ${formatCrossSectionDimension(material.wallThickness, material.isMetric)}${unit} wall`
      : '';
    return `${height} × ${width}${unit}${wall}`;
  }

  if (material.type === 'Round') {
    const diameter = formatCrossSectionDimension(material.diameter, material.isMetric);
    const wall = material.wallThickness
      ? ` × ${formatCrossSectionDimension(material.wallThickness, material.isMetric)}${unit} wall`
      : '';
    return `Ø${diameter}${unit}${wall}`;
  }

  return '';
}

function compareMaterials(a: Material, b: Material) {
  const materialCompare = (a.materialType || '').localeCompare(b.materialType || '');
  if (materialCompare !== 0) return materialCompare;

  const typeOrder: Record<string, number> = { Flat: 0, Round: 1, Piece: 2 };
  const typeCompare =
    (typeOrder[getListType(a) ?? ''] ?? 99) - (typeOrder[getListType(b) ?? ''] ?? 99);
  if (typeCompare !== 0) return typeCompare;

  const aDims = getSortDimensions(a);
  const bDims = getSortDimensions(b);

  for (let index = 0; index < Math.max(aDims.length, bDims.length); index++) {
    const diff = (aDims[index] ?? 0) - (bDims[index] ?? 0);
    if (diff !== 0) return diff;
  }

  return (a.description || '').localeCompare(b.description || '');
}

function getSortDimensions(material: Material): number[] {
  const length = material.length ?? 0;
  const wall = material.wallThickness ?? 0;

  if (material.type === 'Flat') {
    const height = material.height ?? 0;
    const width = material.width ?? 0;
    const small = Math.min(height, width);
    const large = Math.max(height, width);
    return [small, large, wall, length];
  }

  if (material.type === 'Round') {
    const diameter = material.diameter ?? 0;
    return [diameter, wall, length];
  }

  return [length];
}
</script>

<style scoped>
.material-filters {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  gap: 4px 10px;
}

.material-filters__label {
  font-size: 0.8rem;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}

.material-filters__group {
  width: 100%;
  height: 28px;
}

.material-filters__group .v-btn {
  flex: 1 1 0;
  min-width: 0;
  height: 28px;
  font-size: 0.75rem;
}

.materials-list {
  max-height: calc(100vh - 180px);
  overflow-y: auto;
}

.material-row {
  min-height: 48px;
  padding-top: 4px;
  padding-bottom: 4px;
  border-radius: 6px;
}

.material-row--selected {
  background-color: rgba(var(--v-theme-primary), 0.12);
}

.material-title {
  font-size: 0.95rem;
  font-weight: 500;
  line-height: 1.15rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.material-subtitle {
  font-size: 0.8rem;
  line-height: 1rem;
  color: rgb(var(--v-theme-on-surface), 0.7);
}

.selected-item,
.material-row--selected,
.v-list-item--active {
  background-color: rgba(var(--v-theme-primary), 0.12);
}
</style>
