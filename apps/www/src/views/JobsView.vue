<template>
  <v-card class="jobs-view-card">
    <v-card-title class="header mt-4">
      <div class="d-flex flex-column">
        <span>Jobs</span>
        <div class="parts-summary-row text-title-small text-medium-emphasis">
          <span>{{ jobsCountLabel }}</span>
          <span v-if="isAdmin">|</span>
          <button v-if="isAdmin" class="show-value-button" type="button" @click="toggleTotalValue">
            {{ revealedTotalValue }}
          </button>
        </div>
      </div>
      <div class="header-actions">
        <!-- Narrows to jobs for parts the app bar's departments can run, when the filter leaves some out. -->
        <v-checkbox
          v-if="hasDepartmentFilter"
          v-model="filters.myDepartments"
          class="jobs-department-toggle mr-2"
          color="primary"
          density="compact"
          hide-details
          :label="`Only ${departmentFilterLabel}`"
          title="Only jobs whose part has a routing op these departments' machines can run, which takes in departments with the same machine type (3 Axis, Robodrill and DT are all mills)"
        />
        <v-menu :close-on-content-click="false" location="bottom end">
          <template #activator="{ props: activatorProps }">
            <v-btn
              v-bind="activatorProps"
              aria-label="Show or hide columns"
              class="mr-2 text-medium-emphasis"
              icon="mdi-view-column-outline"
              title="Show or hide columns"
              variant="text"
            />
          </template>

          <v-list density="compact">
            <v-list-subheader>Visible Columns</v-list-subheader>
            <v-list-item v-for="column in toggleableHeaders" :key="column.key" density="compact">
              <template #prepend>
                <v-checkbox-btn
                  :model-value="!hiddenHeaderKeys.includes(column.key)"
                  @update:model-value="toggleHeader(column.key, $event)"
                />
              </template>
              <v-list-item-title>{{ column.title }}</v-list-item-title>
            </v-list-item>
          </v-list>
        </v-menu>

        <v-btn color="primary" prepend-icon="mdi-plus" @click="openCreateDialog">
          Create Job
        </v-btn>
      </div>
    </v-card-title>

    <v-card-text class="jobs-view-card__body">
      <!-- Phones: Job # and Search on one row, Customer and Status on the next. -->
      <v-row>
        <v-col cols="4" md="2">
          <v-text-field
            v-model="filters.jobNumber"
            clearable
            hide-details
            inputmode="numeric"
            label="Job #"
            prepend-inner-icon="mdi-pound"
            single-line
            variant="outlined"
            @click:clear="clearJobNumberFilter"
            @keydown.enter.prevent="openJobNumberResult"
          />
        </v-col>
        <v-col cols="8" md="5">
          <v-text-field
            v-model="filters.search"
            clearable
            label="Search"
            prepend-inner-icon="mdi-magnify"
            single-line
            variant="outlined"
            @click:clear="clearSearchFilter"
          >
            <template #details>
              <div class="search-details">
                <button class="clear-filters-hint" type="button" @click="clearFilters">
                  Clear all filters
                </button>
              </div>
            </template>
          </v-text-field>
        </v-col>
        <v-col cols="6" md="3">
          <CustomerSelect
            v-model="filters.customer"
            clearable
            hide-details
            label="Customer"
            variant="outlined"
          />
        </v-col>
        <v-col cols="6" md="2">
          <v-select
            v-model="filters.status"
            hide-details
            item-title="title"
            item-value="value"
            :items="statusFilterOptions"
            label="Status"
            variant="outlined"
          />
        </v-col>
      </v-row>

      <InfiniteScrollDataTable
        ref="tableRef"
        :has-more="jobsStore.hasMore"
        :headers="headers"
        :items="jobsStore.jobs"
        :loading="jobsStore.loading"
        :loading-more="jobsStore.loading && jobsStore.jobs.length > 0"
        :sort-by="sortBy"
        @click:row="openDetails"
        @load-more="loadMore"
        @update:sort-by="updateSortBy"
      >
        <template #['item.jobNumber']="{ item }">
          <!-- Rush shows here so the Priority column, blank on most rows, can stay hidden. -->
          <div class="job-number-cell">
            <span class="job-number">#{{ item.jobNumber }}</span>
            <v-chip
              v-if="item.priority === 'rush'"
              class="job-number-cell__rush"
              color="error"
              label
              size="x-small"
              variant="flat"
            >
              Rush
            </v-chip>
          </div>
        </template>

        <template #['item.img']="{ item }">
          <v-hover>
            <template #default="{ props }">
              <img
                v-if="hasPartImage(item)"
                v-bind="props"
                :id="item._id"
                alt=""
                class="table-thumb part-img"
                decoding="async"
                loading="lazy"
                :src="displayPartImageSrc(item)"
                @error="markImageMissing(item._id)"
                @mouseenter="showExpandedImage(item, $event)"
                @mouseleave="hideExpandedImage"
              />
              <MissingImage v-else class="table-thumb part-img-fallback" />
            </template>
          </v-hover>
        </template>

        <template #['item.customerName']="{ item }"> {{ displayCustomerName(item) }} </template>

        <template #['item.partNumber']="{ item }">
          <div class="part-cell" :title="displayPartDescription(item)">
            <span class="part-cell__number">{{ displayPartNumber(item) }}</span>
            <span class="part-cell__description">{{ displayPartDescription(item) }}</span>
          </div>
        </template>

        <template #['item.material']="{ item }">
          <MaterialSwatch :on-hand="item.materialOnHandOn" :ordered="item.materialOrderedOn" />
        </template>

        <template #['item.status']="{ item }">
          <div class="status-cell">
            <v-chip :color="statusColor(item.status)" size="small">
              {{ statusLabel(item.status) }}
            </v-chip>
            <JobIdleChip :job="item" size="small" />
          </div>
        </template>

        <template #['item.priority']="{ item }">
          <!-- Only rush and low are shown; normal is the default and was on every row. -->
          <v-chip
            v-if="item.priority && item.priority !== 'normal'"
            :color="priorityColor(item.priority)"
            size="small"
            variant="tonal"
          >
            {{ item.priority }}
          </v-chip>
        </template>

        <template #['item.dueDate']="{ item }">
          <JobDueChip
            v-if="item.dueDate"
            :closed="item.status === 'closed'"
            :due-date="item.dueDate"
            size="small"
          />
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
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue';
import { type LocationQueryValue, useRoute } from 'vue-router';
import CustomerSelect from '@/components/CustomerSelect.vue';
import HoverImagePreview from '@/components/HoverImagePreview.vue';
import InfiniteScrollDataTable from '@/components/InfiniteScrollDataTable.vue';
import JobDueChip from '@/components/jobs/JobDueChip.vue';
import JobIdleChip from '@/components/jobs/JobIdleChip.vue';
import MaterialSwatch from '@/components/jobs/MaterialSwatch.vue';
import MissingImage from '@/components/MissingImage.vue';
import { useDebouncedCallback } from '@/lib/debounce';
import { formatRelativeDate } from '@/lib/job_dates';
import router from '@/router';
import {
  departmentFilterLabel,
  hasDepartmentFilter,
  loadDepartmentMachineTypes,
  partDepartmentIds,
} from '@/state/departmentFilter';
import { isAdmin } from '@/state/device';
import { useJobsStore } from '@/stores/jobs_store';
import { usePartImagesStore } from '@/stores/part_images_store';

const partImages = usePartImagesStore();

type FilterStatus = 'all' | 'closed' | 'in_process' | 'machining_complete' | 'not_closed';

type JobSortKey =
  | 'jobNumber'
  | 'partNumber'
  | 'customerName'
  | 'qty'
  | 'status'
  | 'priority'
  | 'dueDate'
  | 'completedOn'
  | 'customerPo';

type JobFilterQueryKey =
  | 'search'
  | 'jobNumber'
  | 'customer'
  | 'status'
  | 'mydepartments'
  | 'sort'
  | 'order';

const FILTER_QUERY_KEYS: JobFilterQueryKey[] = [
  'search',
  'jobNumber',
  'customer',
  'status',
  'mydepartments',
  'sort',
  'order',
];
const SORTABLE_JOB_KEYS: JobSortKey[] = [
  'jobNumber',
  'partNumber',
  'customerName',
  'qty',
  'status',
  'priority',
  'dueDate',
  'completedOn',
  'customerPo',
];

const route = useRoute();
const jobsStore = useJobsStore();
const tableRef = ref<InstanceType<typeof InfiniteScrollDataTable> | null>(null);
const sortBy = ref<Array<{ key: string; order: 'asc' | 'desc' }>>([]);
const missingImageIds = ref<Record<string, boolean>>({});
const isTotalValueVisible = ref(false);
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
const triggerFilterSync = useDebouncedCallback(syncFiltersToQuery, 250);

const filters = reactive<{
  search: string;
  jobNumber: string;
  customer: string | null;
  status: FilterStatus;
  myDepartments: boolean;
}>({
  search: '',
  jobNumber: '',
  customer: null,
  status: 'not_closed',
  myDepartments: false,
});

// Job# stays pinned while the table scrolls sideways on narrow screens.
const allHeaders = computed(() => [
  {
    title: 'Job#',
    key: 'jobNumber',
    width: 60,
    minWidth: 60,
    fixed: true,
    align: 'center' as const,
    headerProps: { class: 'job-number-th' },
  },
  { title: '', key: 'img', width: 124, sortable: false },
  { title: 'Part', key: 'partNumber' },
  { title: 'Customer', key: 'customerName' },
  { title: 'Qty', key: 'qty', width: 90 },
  { title: 'Material', key: 'material', width: 110, sortable: false, align: 'center' as const },
  { title: 'Status', key: 'status', width: 110, align: 'center' as const },
  { title: 'Priority', key: 'priority', width: 110, align: 'center' as const },
  {
    title: 'Due',
    key: 'dueDate',
    width: 130,
    format: formatRelativeDate,
    align: 'center' as const,
  },
  // Only closed jobs have a completed date, so the column is empty unless they can show.
  ...(showsClosedJobs.value
    ? [{ title: 'Completed', key: 'completedOn', width: 130, format: formatRelativeDate }]
    : []),
  { title: 'PO', key: 'customerPo' },
]);

// The column chooser saves the columns someone hid, so a column added later shows by default.
// v2 added Priority to the default hidden set (rush now shows by the job number); an older saved
// list carries over with Priority added.
const HIDDEN_COLUMNS_STORAGE_KEY = 'jobs-table-hidden-columns-v2';
const LEGACY_HIDDEN_COLUMNS_STORAGE_KEY = 'jobs-table-hidden-columns';
const DEFAULT_HIDDEN_COLUMNS = ['priority'];
// Job# and the picture always show.
const ALWAYS_VISIBLE_COLUMNS = ['jobNumber', 'img'];

const hiddenHeaderKeys = ref<string[]>(readHiddenHeaderKeys());

const toggleableHeaders = computed(() =>
  allHeaders.value.filter((header) => !ALWAYS_VISIBLE_COLUMNS.includes(header.key)),
);

const headers = computed(() =>
  allHeaders.value.filter((header) => !hiddenHeaderKeys.value.includes(header.key)),
);

function readHiddenHeaderKeys() {
  const storedValue = window.localStorage.getItem(HIDDEN_COLUMNS_STORAGE_KEY);
  if (storedValue == null) {
    const legacyValue = window.localStorage.getItem(LEGACY_HIDDEN_COLUMNS_STORAGE_KEY);
    return [...new Set([...parseHiddenHeaderKeys(legacyValue), ...DEFAULT_HIDDEN_COLUMNS])];
  }
  return parseHiddenHeaderKeys(storedValue);
}

function parseHiddenHeaderKeys(storedValue: string | null) {
  if (!storedValue) return [];
  try {
    const parsedValue: unknown = JSON.parse(storedValue);
    return Array.isArray(parsedValue)
      ? parsedValue.filter((value): value is string => typeof value === 'string')
      : [];
  } catch {
    return [];
  }
}

function toggleHeader(key: string, visible: boolean | null) {
  hiddenHeaderKeys.value = visible
    ? hiddenHeaderKeys.value.filter((hiddenKey) => hiddenKey !== key)
    : [...new Set([...hiddenHeaderKeys.value, key])];
  window.localStorage.setItem(HIDDEN_COLUMNS_STORAGE_KEY, JSON.stringify(hiddenHeaderKeys.value));
}

const showsClosedJobs = computed(
  () =>
    filters.status === 'all' || filters.status === 'closed' || Boolean(filters.jobNumber.trim()),
);

// Re-measure the table when a column is shown or hidden.
watch(headers, async () => {
  await tableRef.value?.refreshLayout?.();
});

const statusFilterOptions = [
  { title: 'All', value: 'all' },
  { title: 'Closed', value: 'closed' },
  { title: 'In Process', value: 'in_process' },
  { title: 'Machining Complete', value: 'machining_complete' },
  { title: 'Not Closed', value: 'not_closed' },
];

const jobsCountLabel = computed(() => {
  const count = jobsStore.total;
  if (count === 1) return '1 job';
  return `${count} jobs`;
});

const revealedTotalValue = computed(() => {
  if (!isTotalValueVisible.value) return 'Show Value';

  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
  }).format(jobsStore.totalValue);
});

watch(
  () => route.query,
  () => {
    applyRouteFilters();
    void applyFilters();
  },
  { immediate: true },
);

watch(
  () => filters.customer,
  () => {
    syncFiltersToQuery();
  },
);

watch(
  () => filters.status,
  () => {
    syncFiltersToQuery();
  },
);

watch(
  () => filters.myDepartments,
  () => {
    syncFiltersToQuery();
  },
);

watch(partDepartmentIds, (next, previous) => {
  if (filters.myDepartments && next.join(',') !== previous?.join(',')) void applyFilters();
});

void loadDepartmentMachineTypes();

watch(() => filters.search, triggerFilterSync);

watch(() => filters.jobNumber, triggerFilterSync);

onMounted(async () => {
  await nextTick();
  await tableRef.value?.refreshLayout?.();
});

function applyRouteFilters() {
  filters.search = firstQueryValue(route.query.search) ?? '';
  filters.jobNumber = firstQueryValue(route.query.jobNumber) ?? '';
  filters.customer = firstQueryValue(route.query.customer) ?? null;
  filters.myDepartments = firstQueryValue(route.query.mydepartments) === 'true';

  const routeStatus = firstQueryValue(route.query.status);
  filters.status =
    routeStatus === 'all' ||
    routeStatus === 'closed' ||
    routeStatus === 'in_process' ||
    routeStatus === 'machining_complete' ||
    routeStatus === 'not_closed'
      ? routeStatus
      : routeStatus === 'open'
        ? 'not_closed'
        : 'not_closed';

  const requestedSortKey = firstQueryValue(route.query.sort);
  const sortKey = requestedSortKey && isJobSortKey(requestedSortKey) ? requestedSortKey : undefined;
  const sortOrder = firstQueryValue(route.query.order) === 'desc' ? 'desc' : 'asc';
  sortBy.value = sortKey ? [{ key: sortKey, order: sortOrder }] : [];
}

function syncFiltersToQuery() {
  const nextQuery = buildFilterQuery();

  if (areFilterQueriesEqual(route.query, nextQuery)) {
    return;
  }

  router.replace({ query: nextQuery });
}

async function applyFilters() {
  const normalizedJobNumber = Number.parseInt(filters.jobNumber.trim(), 10);
  const hasJobNumberFilter = Number.isInteger(normalizedJobNumber) && normalizedJobNumber > 0;

  await jobsStore.fetch({
    search: filters.search.trim() || undefined,
    jobNumber: hasJobNumberFilter ? normalizedJobNumber : undefined,
    customer: filters.customer || undefined,
    status: hasJobNumberFilter || filters.status === 'all' ? undefined : filters.status,
    // A job number finds that job whatever its department, as it does whatever its status.
    departments:
      hasJobNumberFilter || !filters.myDepartments || !hasDepartmentFilter.value
        ? undefined
        : partDepartmentIds.value.join(',') || 'none',
    sort: sortBy.value[0]?.key || undefined,
    order: sortBy.value[0]?.order || undefined,
  });
}

async function clearFilters() {
  filters.search = '';
  filters.jobNumber = '';
  filters.customer = null;
  filters.status = 'not_closed';
  filters.myDepartments = false;
  sortBy.value = [];
  syncFiltersToQuery();
}

function clearSearchFilter() {
  filters.search = '';
  syncFiltersToQuery();
}

function clearJobNumberFilter() {
  filters.jobNumber = '';
  syncFiltersToQuery();
}

function toggleTotalValue() {
  isTotalValueVisible.value = !isTotalValueVisible.value;
}

function buildFilterQuery() {
  const trimmedJobNumber = filters.jobNumber.trim();

  const baseQuery = Object.fromEntries(
    Object.entries(route.query).filter(
      ([key]) => !FILTER_QUERY_KEYS.includes(key as JobFilterQueryKey),
    ),
  );

  return {
    ...baseQuery,
    ...(filters.search.trim() ? { search: filters.search.trim() } : {}),
    ...(trimmedJobNumber ? { jobNumber: trimmedJobNumber } : {}),
    ...(filters.customer ? { customer: filters.customer } : {}),
    ...(trimmedJobNumber || filters.status === 'not_closed' ? {} : { status: filters.status }),
    ...(filters.myDepartments ? { mydepartments: 'true' } : {}),
    ...(sortBy.value[0]?.key ? { sort: sortBy.value[0].key, order: sortBy.value[0].order } : {}),
  };
}

async function openJobNumberResult() {
  if (!filters.jobNumber.trim()) return;

  await applyFilters();

  const [job] = jobsStore.jobs;
  if (jobsStore.total === 1 && job) {
    router.push({ name: 'viewJob', params: { id: job._id } });
    return;
  }

  syncFiltersToQuery();
}

function isJobSortKey(value: string): value is JobSortKey {
  return SORTABLE_JOB_KEYS.includes(value as JobSortKey);
}

function firstQueryValue(value: LocationQueryValue | LocationQueryValue[] | undefined) {
  if (Array.isArray(value)) return value[0] ?? undefined;
  return typeof value === 'string' ? value : undefined;
}

function areFilterQueriesEqual(
  currentQuery: Record<string, unknown>,
  nextQuery: Record<string, string | undefined>,
) {
  const currentEntries = Object.entries(currentQuery)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => [key, Array.isArray(value) ? value.join(',') : String(value)]);
  const nextEntries = Object.entries(nextQuery)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => [key, String(value)]);

  if (currentEntries.length !== nextEntries.length) return false;

  return currentEntries.every(([key, value]) => {
    return nextEntries.some(([nextKey, nextValue]) => nextKey === key && nextValue === value);
  });
}

async function loadMore() {
  await jobsStore.fetchNextPage();
}

function updateSortBy(value: Array<{ key: string; order: 'asc' | 'desc' }>) {
  sortBy.value = value.length ? value : [];
  syncFiltersToQuery();
}

function openCreateDialog() {
  router.push({ name: 'createJob' });
}

function openDetails(_event: unknown, { item }: { item: Job }) {
  router.push({ name: 'viewJob', params: { id: item._id } });
}

function displayCustomerName(job: Job) {
  return job.customerName || (typeof job.customer === 'string' ? '' : job.customer?.name || '');
}

function displayPartNumber(job: Job) {
  return (typeof job.part === 'string' ? '' : job.part?.part || '') || job.partNumber || '';
}

function displayPartDescription(job: Job) {
  return (
    (typeof job.part === 'string' ? '' : job.part?.description || '') || job.partDescription || ''
  );
}

function displayPartImageSrc(job: Job) {
  return partImages.resolvePart(job.part);
}

function hasPartImage(job: Job) {
  return Boolean(displayPartImageSrc(job)) && !missingImageIds.value[job._id];
}

function markImageMissing(jobId: string) {
  missingImageIds.value = {
    ...missingImageIds.value,
    [jobId]: true,
  };

  if (expandedImage.value.visible && expandedImage.value.partId === jobId) {
    hideExpandedImage();
  }
}

function showExpandedImage(job: Job, event: MouseEvent) {
  const src = displayPartImageSrc(job);
  if (!src || !hasPartImage(job)) return;

  const target = event.target as HTMLElement;
  expandedImage.value = {
    visible: true,
    partId: job._id,
    src,
    anchor: target.getBoundingClientRect(),
    title: [`Job #${job.jobNumber}`, displayPartNumber(job)].filter(Boolean).join(' · '),
    subtitle: displayPartDescription(job),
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

function priorityColor(priority: JobPriority | undefined) {
  if (priority === 'rush') return 'error';
  if (priority === 'low') return 'grey';
  return 'primary';
}

function statusColor(status: JobStatus) {
  if (status === 'closed') return 'grey';
  if (status === 'machining_complete') return 'info';
  if (status === 'in_process') return 'inProcess';
  return 'success';
}

function statusLabel(status: JobStatus) {
  if (status === 'machining_complete') return 'Machining Complete';
  if (status === 'in_process') return 'In Process';
  if (status === 'closed') return 'Closed';
  return 'Open';
}
</script>

<style scoped>
.jobs-view-card,
.jobs-view-card__body {
  height: calc(100vh - 88px);
}

.header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}

.header-actions {
  display: flex;
  align-items: center;
  gap: 12px;
}

.jobs-department-toggle {
  flex: none;
}

.parts-summary-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.search-details {
  display: flex;
  justify-content: flex-start;
}

.clear-filters-hint {
  border: 0;
  padding: 0;
  background: none;
  color: rgb(var(--v-theme-primary));
  cursor: pointer;
  font: inherit;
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

.job-number {
  font-weight: 700;
}

.job-number-cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
}

.job-number-cell__rush {
  font-weight: 700;
  letter-spacing: 0.02em;
}

.part-img {
  cursor: zoom-in;
}

.part-img-fallback {
  font-size: 18px;
}

.status-cell {
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
}

.part-cell {
  display: flex;
  flex-direction: column;
  min-width: 0;
  max-width: 16rem;
}

/* Job# is sized for four digits. The sort arrow floats over the header edge instead of
   reserving 21px of width it only uses when sorted or hovered. */
.jobs-view-card__body :deep(.job-number-th .v-data-table-header__sort-icon) {
  position: absolute;
  inset-inline-end: -4px;
}

/* Ten columns at 16px a side left the table wider than a laptop screen. */
.jobs-view-card__body :deep(.v-table__wrapper > table > thead > tr > th),
.jobs-view-card__body :deep(.v-table__wrapper > table > tbody > tr > td) {
  padding-inline: 8px;
}

.part-cell__number {
  font-weight: 600;
}

/* Zero min-content, so the description gives way (with "…") instead of pushing the table wider than
   the screen; the part number still sets the column's minimum. */
.part-cell__description {
  width: 0;
  min-width: 100%;
  font-size: 0.85rem;
  color: rgba(var(--v-theme-on-surface), 0.6);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
