<template>
  <v-card class="infinite-scroll-view-card">
    <v-card-title class="header mt-4">
      <div class="d-flex flex-column">
        <span>Parts</span>
        <div class="parts-summary-row text-title-small text-medium-emphasis">
          <span>{{ partStore.total }} Results</span>
          <span v-if="isAdmin">|</span>
          <button v-if="isAdmin" class="show-value-button" type="button" @click="toggleTotalValue">
            {{ revealedTotalValue }}
          </button>
        </div>
      </div>
      <div class="header-actions">
        <v-checkbox
          v-model="showSubComponents"
          class="parts-sub-toggle mr-2"
          color="primary"
          density="compact"
          hide-details
          label="Show Subcomponents"
          @update:model-value="syncFiltersToQuery"
        />
        <!-- Narrows to parts the app bar's departments can run, when the filter leaves some out. -->
        <v-checkbox
          v-if="hasDepartmentFilter"
          v-model="onlyMyDepartments"
          class="parts-sub-toggle mr-2"
          color="primary"
          density="compact"
          hide-details
          :label="`Only ${departmentFilterLabel}`"
          title="Only parts with a routing op these departments' machines can run, which takes in departments with the same machine type (3 Axis, Robodrill and DT are all mills)"
          @update:model-value="syncFiltersToQuery"
        />
        <v-menu :close-on-content-click="false" location="bottom end">
          <template #activator="{ props: activatorProps }">
            <v-icon
              v-bind="activatorProps"
              aria-label="Show Columns"
              class="mr-2 text-medium-emphasis"
              icon="mdi-view-column-outline"
              size="24"
            />
          </template>

          <v-list density="compact">
            <v-list-subheader>Visible Columns</v-list-subheader>
            <v-list-item v-for="column in toggleableHeaders" :key="column.key" density="compact">
              <template #prepend>
                <v-checkbox-btn
                  :model-value="visibleHeaderKeys.includes(column.key)"
                  @update:model-value="toggleHeader(column.key, $event)"
                />
              </template>
              <v-list-item-title>{{ column.title }}</v-list-item-title>
            </v-list-item>
          </v-list>
        </v-menu>

        <v-btn
          aria-label="Part locations"
          class="mr-2 text-medium-emphasis"
          density="compact"
          icon
          title="Part locations"
          :to="{ name: 'locations', query: { source: 'parts' } }"
          variant="text"
        >
          <v-icon icon="mdi-map-marker-outline" size="24" />
        </v-btn>

        <v-btn color="primary" link prepend-icon="mdi-plus" :to="{ name: 'createPart' }">
          Create New Part
        </v-btn>
      </div>
    </v-card-title>
    <v-card-text class="infinite-scroll-view-card__body">
      <v-row no-gutters>
        <v-col cols="8">
          <v-text-field
            v-model="search"
            class="my-2 mr-2"
            clearable
            label="Search"
            prepend-inner-icon="mdi-magnify"
            single-line
            variant="outlined"
            @update:model-value="syncFiltersToQuery"
          >
            <template #details>
              <div class="search-details">
                <button class="clear-filters-hint" type="button" @click="clearAllFilters">
                  Clear all filters
                </button>
              </div>
            </template>
          </v-text-field>
        </v-col>
        <v-col cols="4">
          <CustomerSelect
            v-model="selectedCustomerId"
            class="my-2 ml-2"
            clearable
            hide-details
            label="Customer"
            variant="outlined"
            @update:model-value="syncFiltersToQuery"
          />
        </v-col>
      </v-row>
      <InfiniteScrollDataTable
        ref="tableRef"
        :custom-key-sort="customKeySort"
        :has-more="partStore.listHasMore"
        :headers="visibleHeaders"
        :items="partStore.listParts"
        :loading="partStore.listLoading"
        :loading-more="partStore.listLoadingMore"
        :sort-by="sortBy"
        @click:row="openPart"
        @load-more="loadMore"
        @update:sort-by="updateSortBy"
      >
        <template #['header.shopRate']="{ column, getSortIcon }">
          <div class="rate-header">
            <span>{{ column.title }}</span>
            <v-tooltip location="bottom" open-delay="100">
              <template #activator="{ props: tooltipProps }">
                <v-icon
                  v-bind="tooltipProps"
                  aria-label="What the rate colors mean"
                  class="rate-header__help"
                  icon="mdi-help-circle-outline"
                  size="16"
                  @click.stop
                />
              </template>
              <RateBandsKey />
            </v-tooltip>
            <v-icon class="v-data-table-header__sort-icon" :icon="getSortIcon(column)" size="16" />
          </div>
        </template>
        <template #['item.shopRate']="{ item }">
          <div class="rate-pill-cell">
            <PartRatePill
              class="rate-pill-cell__pill"
              :rate="item.derived?.shopRate"
              :state="getRateState(item)"
              :structure="getRateStructure(item)"
              :title="getRateSwatchTitle(item)"
              @click.stop="openPartCost(item)"
            />
          </div>
        </template>
        <template #['item.img']="{ item }">
          <v-hover>
            <template #default="{ isHovering, props }">
              <img
                v-if="hasPartImage(item)"
                v-bind="props"
                :id="item._id"
                alt=""
                class="table-thumb part-img"
                decoding="async"
                loading="lazy"
                :src="item.img"
                @error="markImageMissing(item._id)"
                @mouseenter="showExpandedImage(item, $event)"
                @mouseleave="hideExpandedImage"
              />
              <MissingImage v-else class="table-thumb part-img-fallback" />
            </template>
          </v-hover>
        </template>
        <template #['item.location']="{ item }"> {{ location(item) }} </template>
        <template #['item.stock']="{ item }">
          <div class="d-flex align-center">
            <v-dialog max-width="500">
              <template #activator="{ props: activatorProps }">
                <v-btn v-bind="activatorProps">
                  <span class="stock mr-2"> {{ item.stock }} </span>
                  <v-icon color="secondary" icon="mdi-contrast" size="large" />
                </v-btn>
              </template>

              <template #default="{ isActive }">
                <v-card>
                  <PartsAdjustStockDialog :part="item" @close-dialog="isActive.value = false" />
                </v-card>
              </template>
            </v-dialog>
          </div>
        </template>
      </InfiniteScrollDataTable>
    </v-card-text>
  </v-card>

  <HoverImagePreview
    :anchor="expandedImage.anchor"
    :src="expandedImage.visible ? expandedImage.src : null"
    :subtitle="expandedImage.subtitle"
    :title="expandedImage.title"
  />
</template>

<script setup lang="ts">
import { hasIncompletePartCostData } from '@repo/utilities/parts';
import { computed, nextTick, ref, watch } from 'vue';
import { type LocationQueryValue, type LocationQueryValueRaw, useRoute } from 'vue-router';
import CustomerSelect from '@/components/CustomerSelect.vue';
import HoverImagePreview from '@/components/HoverImagePreview.vue';
import InfiniteScrollDataTable from '@/components/InfiniteScrollDataTable.vue';
import MissingImage from '@/components/MissingImage.vue';
import PartRatePill from '@/components/parts/PartRatePill.vue';
import PartsAdjustStockDialog from '@/components/parts/PartsAdjustStockDialog.vue';
import RateBandsKey from '@/components/parts/RateBandsKey.vue';
import { useDocumentScrollLock } from '@/lib/useDocumentScrollLock';
import router from '@/router';
import {
  departmentFilterLabel,
  hasDepartmentFilter,
  loadDepartmentMachineTypes,
  partDepartmentIds,
} from '@/state/departmentFilter';
import { isAdmin } from '@/state/device';
import { usePartStore } from '@/stores/parts_store';

type PartsListRow = Part & {
  shopRate: number;
  hasSubComponents: boolean;
  isSubComponent: boolean;
  hasNoProductPrice: boolean;
};

const partStore = usePartStore();
const route = useRoute();

useDocumentScrollLock();

const listPageSize = 30;
const VISIBLE_COLUMNS_STORAGE_KEY = 'parts-table-visible-columns';
const sortBy = ref<Array<{ key: string; order: 'asc' | 'desc' }>>([{ key: 'part', order: 'asc' }]);
const search = ref('');
const selectedCustomerId = ref<string | null>(null);
const showSubComponents = ref(false);
const onlyMyDepartments = ref(false);
const isTotalValueVisible = ref(false);
const missingImageIds = ref<Record<string, boolean>>({});
const visibleHeaderKeys = ref<string[]>([]);
const tableRef = ref<InstanceType<typeof InfiniteScrollDataTable> | null>(null);
const FILTER_QUERY_KEYS = [
  'search',
  'customer',
  'subcomponents',
  'mydepartments',
  'sort',
  'order',
] as const;
const isFilterQueryKey = (key: string): key is (typeof FILTER_QUERY_KEYS)[number] =>
  FILTER_QUERY_KEYS.includes(key as (typeof FILTER_QUERY_KEYS)[number]);

const headers = [
  {
    key: 'img',
    width: 150,
    sortable: false,
  },
  {
    title: 'Part #',
    key: 'part',
  },
  {
    title: 'Description',
    key: 'description',
  },

  {
    key: 'customer.name',
    title: 'Customer',
  },
  {
    title: '$/hr',
    key: 'shopRate',
    width: 96,
  },
  {
    title: 'Price',
    key: 'price',
    width: 80,
    format: (value: unknown) => (typeof value === 'number' ? `$${value.toFixed(2)}` : ''),
  },
  {
    title: 'Location',
    key: 'location',
  },
  {
    title: 'Stock',
    key: 'stock',
  },
];

const toggleableHeaders = computed(() => {
  return headers.filter((header) => {
    if (!header.title || header.key === 'img') return false;
    return true;
  });
});

const visibleHeaders = computed(() => {
  return headers.filter((header) => {
    if (header.key === 'img') return true;
    return visibleHeaderKeys.value.includes(header.key);
  });
});

const customKeySort = computed(() => {
  return Object.fromEntries(visibleHeaders.value.map(({ key }) => [key, () => 0]));
});

const revealedTotalValue = computed(() => {
  if (!isTotalValueVisible.value) return 'Show Value';

  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
  }).format(partStore.totalValue);
});

function syncVisibleHeaders() {
  const availableHeaders = headers.filter((header) => {
    if (header.key === 'img') return false;
    return true;
  });
  const candidateKeys = visibleHeaderKeys.value.length
    ? visibleHeaderKeys.value
    : getStoredVisibleHeaderKeys();

  visibleHeaderKeys.value = candidateKeys.length
    ? availableHeaders
        .filter((header) => candidateKeys.includes(header.key))
        .map((header) => header.key)
    : availableHeaders.map((header) => header.key);
}

function toggleHeader(key: string, enabled: boolean | null) {
  if (enabled) {
    if (!visibleHeaderKeys.value.includes(key)) {
      visibleHeaderKeys.value = [...visibleHeaderKeys.value, key];
    }
    return;
  }

  visibleHeaderKeys.value = visibleHeaderKeys.value.filter((headerKey) => headerKey !== key);
}

function getStoredVisibleHeaderKeys() {
  if (typeof window === 'undefined') return [];

  const storedValue = window.localStorage.getItem(VISIBLE_COLUMNS_STORAGE_KEY);
  if (!storedValue) return [];

  try {
    const parsedValue = JSON.parse(storedValue);
    return Array.isArray(parsedValue)
      ? parsedValue.filter((value): value is string => typeof value === 'string')
      : [];
  } catch {
    return [];
  }
}

function persistVisibleHeaderKeys() {
  if (typeof window === 'undefined') return;

  window.localStorage.setItem(VISIBLE_COLUMNS_STORAGE_KEY, JSON.stringify(visibleHeaderKeys.value));
}

watch(
  () => route.query,
  () => {
    applyRouteFilters();
    void fetchParts();
  },
  { immediate: true },
);

watch(
  () => partStore.listParts,
  async () => {
    await tableRef.value?.refreshLayout();
    if (!partStore.lastId) return;
    await nextTick();
    const el = document.getElementById(partStore.lastId);
    if (el) {
      const parent = el.parentElement?.parentElement;
      if (parent) {
        parent.classList.add('highlighted');
      }
      partStore.setLastId(null);
    }
  },
  { immediate: true },
);

watch(
  () => partStore.listParts.length,
  async () => {
    await tableRef.value?.refreshLayout();
  },
);

watch(visibleHeaders, async () => {
  await tableRef.value?.refreshLayout();
});

watch(visibleHeaderKeys, () => {
  persistVisibleHeaderKeys();
});

visibleHeaderKeys.value = getStoredVisibleHeaderKeys();
syncVisibleHeaders();

async function fetchParts() {
  partStore.resetList();
  await partStore.fetchList({
    search: search.value || undefined,
    customer: selectedCustomerId.value || undefined,
    includeSubcomponents: showSubComponents.value || undefined,
    departments: departmentsParam(),
    sort: sortBy.value[0]?.key || undefined,
    order: sortBy.value[0]?.order || undefined,
    limit: listPageSize,
    offset: 0,
  });
}

/** The department `_id`s to narrow to, or 'none' when the filter shows no department. */
function departmentsParam(): string | undefined {
  if (!onlyMyDepartments.value || !hasDepartmentFilter.value) return undefined;
  return partDepartmentIds.value.join(',') || 'none';
}

void loadDepartmentMachineTypes();

watch(partDepartmentIds, (next, previous) => {
  if (onlyMyDepartments.value && next.join(',') !== previous?.join(',')) void fetchParts();
});

function updateSortBy(value: Array<{ key: string; order: 'asc' | 'desc' }>) {
  if (partStore.listLoading || partStore.listLoadingMore) return;
  sortBy.value = value.length ? value : [{ key: 'part', order: 'asc' }];
  syncFiltersToQuery();
}

function loadMore() {
  void partStore.fetchNextListPage();
}

function toggleTotalValue() {
  isTotalValueVisible.value = !isTotalValueVisible.value;
}

function getRateState(item: PartsListRow) {
  if (!item.price) return 'none';
  if (hasIncompletePartCostData(item)) return 'incomplete';
  return 'rate';
}

function getRateStructure(item: PartsListRow) {
  if (item.hasSubComponents) return 'assembly';
  if (item.isSubComponent) return 'subcomponent';
  return null;
}

/** Hover text for what the pill can't say; the rate itself is already on the pill. */
function getRateSwatchTitle(item: PartsListRow) {
  if (!item.price) return 'No price';
  if (item.hasSubComponents && item.derived?.hasIncompleteSubComponentCosts)
    return 'Assembly has nested subcomponents with missing cost inputs';
  if (hasIncompletePartCostData(item)) return 'Price set with missing cost inputs';
  if (item.hasSubComponents) return 'Assembly';
  if (item.isSubComponent) return 'Subcomponent';
  return undefined;
}

function openPart(event: unknown, { item }: { item: PartsListRow }) {
  router.push({ name: 'viewPart', params: { id: item._id } });
}

function openPartCost(item: PartsListRow) {
  router.push({ name: 'viewPart', params: { id: item._id }, query: { tab: 'cost' } });
}

function location(part: PartsListRow) {
  let text = part.location || '';
  if (part.position) text += ' - ' + part.position;
  return text;
}

function hasPartImage(part: PartsListRow) {
  return Boolean(part.img?.trim()) && !missingImageIds.value[part._id];
}

function markImageMissing(partId: string) {
  missingImageIds.value = {
    ...missingImageIds.value,
    [partId]: true,
  };
  if (expandedImage.value.visible && expandedImage.value.partId === partId) {
    hideExpandedImage();
  }
}

const expandedImage = ref<{
  visible: boolean;
  partId: string;
  src: string;
  anchor: DOMRect | null;
  title: string;
  subtitle: string;
}>({
  visible: false,
  partId: '',
  src: '',
  anchor: null,
  title: '',
  subtitle: '',
});

function showExpandedImage(part: PartsListRow, event: MouseEvent) {
  if (!hasPartImage(part) || !part.img) return;
  const target = event.target as HTMLElement;
  expandedImage.value = {
    visible: true,
    partId: part._id,
    src: part.img,
    anchor: target.getBoundingClientRect(),
    title: part.part || '',
    subtitle: part.description || '',
  };
}

function hideExpandedImage() {
  expandedImage.value = {
    visible: false,
    partId: '',
    src: '',
    anchor: null,
    title: '',
    subtitle: '',
  };
}

function applyRouteFilters() {
  search.value = firstQueryValue(route.query.search) ?? '';
  selectedCustomerId.value = firstQueryValue(route.query.customer) ?? null;
  showSubComponents.value = firstQueryValue(route.query.subcomponents) === 'true';
  onlyMyDepartments.value = firstQueryValue(route.query.mydepartments) === 'true';
  const sortKey = firstQueryValue(route.query.sort) ?? 'part';
  const sortOrder = firstQueryValue(route.query.order) === 'desc' ? 'desc' : 'asc';
  sortBy.value = [{ key: sortKey, order: sortOrder }];
}

function syncFiltersToQuery() {
  const nextQuery = buildFilterQuery();

  if (areFilterQueriesEqual(route.query, nextQuery)) {
    return;
  }

  router.replace({
    query: nextQuery,
  });
}

function clearAllFilters() {
  search.value = '';
  selectedCustomerId.value = null;
  showSubComponents.value = false;
  onlyMyDepartments.value = false;
  sortBy.value = [{ key: 'part', order: 'asc' }];
  syncFiltersToQuery();
}

function buildFilterQuery() {
  const baseQuery = Object.fromEntries(
    Object.entries(route.query).filter(([key]) => !isFilterQueryKey(key)),
  );

  return {
    ...baseQuery,
    ...(search.value ? { search: search.value } : {}),
    ...(selectedCustomerId.value ? { customer: selectedCustomerId.value } : {}),
    ...(showSubComponents.value ? { subcomponents: 'true' } : {}),
    ...(onlyMyDepartments.value ? { mydepartments: 'true' } : {}),
    ...(sortBy.value[0]?.key ? { sort: sortBy.value[0].key, order: sortBy.value[0].order } : {}),
  };
}

function firstQueryValue(
  value: LocationQueryValue | LocationQueryValue[] | undefined,
): string | undefined {
  const firstValue = Array.isArray(value) ? value[0] : value;
  return firstValue ?? undefined;
}

function areFilterQueriesEqual(
  currentQuery: Record<string, LocationQueryValue | LocationQueryValue[] | undefined>,
  nextQuery: Record<string, LocationQueryValueRaw | LocationQueryValueRaw[] | undefined>,
) {
  const currentEntries = Object.entries(currentQuery)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => [key, Array.isArray(value) ? value.join(',') : String(value)]);
  const nextEntries = Object.entries(nextQuery)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => [key, Array.isArray(value) ? value.join(',') : String(value)]);

  if (currentEntries.length !== nextEntries.length) return false;

  return currentEntries.every(([key, value]) => {
    return nextEntries.some(([nextKey, nextValue]) => nextKey === key && nextValue === value);
  });
}
</script>

<style scoped>
.infinite-scroll-view-card {
  height: calc(100dvh - 64px);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.infinite-scroll-view-card__body {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.header {
  display: flex;
  width: 100%;
  justify-content: space-between;
}

.header-actions {
  display: flex;
  align-items: center;
  /* gap: 1rem; */
}

.parts-summary-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.show-value-button {
  width: fit-content;
  padding: 0;
  border: 0;
  background: transparent;
  color: rgb(var(--v-theme-primary));
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.search-details {
  min-height: 18px;
  padding-top: 2px;
}

.clear-filters-hint {
  padding: 0;
  border: 0;
  background: transparent;
  font-size: 12px;
  font-weight: 300;
  color: rgb(var(--v-theme-primary));
  letter-spacing: 0;
  text-transform: none;
  cursor: pointer;
}

.stock {
  font-weight: bolder;
  font-size: 1.1em;
  min-width: 4ch; /* reserve space for 4 digits */
  text-align: center;
  display: inline-block;
}

.part-img {
  cursor: zoom-in;
}

.rate-pill-cell {
  display: flex;
  justify-content: center;
  align-items: center;
}

.rate-pill-cell__pill {
  cursor: pointer;
}

.rate-header {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
}

.rate-header__help {
  cursor: help;
  opacity: 0.6;
}

.highlighted {
  background: rgba(var(--v-theme-on-surface), 0.06);
}

.parts-sub-toggle {
  margin-top: 0;
}

.part-img-fallback {
  font-size: 18px;
}
</style>
