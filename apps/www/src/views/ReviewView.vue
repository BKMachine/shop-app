<template>
  <v-container class="py-6">
    <v-card class="review" rounded="lg">
      <div class="review__toolbar">
        <div>
          <div class="text-title-large">Review</div>
          <div class="text-body-small text-medium-emphasis">
            Machine cycle times that don't match the routing. Running tasks get a warning to put
            right; ended ones need an answer.
          </div>
        </div>
        <v-spacer />
        <v-btn-toggle
          v-model="tab"
          color="primary"
          density="compact"
          mandatory
          rounded="lg"
          variant="outlined"
        >
          <v-btn size="small" value="open">Open ({{ openReviewCount }})</v-btn>
          <v-btn size="small" value="closed">Closed</v-btn>
        </v-btn-toggle>
        <v-btn
          :loading="refreshing"
          prepend-icon="mdi-refresh"
          size="small"
          title="Read the machines' latest cycle times now, rather than at the next hourly check"
          variant="text"
          @click="refreshNow"
        >
          Check machines now
        </v-btn>
      </div>

      <v-alert v-if="loadError" class="mx-4 mb-2" density="compact" type="warning" variant="tonal">
        {{ loadError }}
      </v-alert>

      <div v-if="tab === 'open'" class="review__list">
        <template v-if="deviceItems.length">
          <h2 class="review__section">New devices waiting for approval</h2>
          <ReviewDeviceCard
            v-for="item in deviceItems"
            :key="item._id"
            :item="item"
            @closed="onClosed"
          />
        </template>
        <ReviewWarnings
          v-if="shownWarnings.length"
          :warnings="shownWarnings"
          @changed="onWarningsChanged"
        />
        <div v-if="hiddenWarningCount" class="review__hidden text-body-small text-medium-emphasis">
          <v-icon icon="mdi-filter" size="16" />
          {{ hiddenWarningCount }} warning{{ hiddenWarningCount === 1 ? '' : 's' }} on machines in
          other departments, hidden by the department filter ({{ departmentFilterLabel }}).
        </div>
        <h2 v-if="warnings.length || deviceItems.length" class="review__section">
          Needs an answer (from ended tasks)
        </h2>
        <div v-if="!loading && !cycleTimeItems.length" class="review__empty text-medium-emphasis">
          {{ emptyText }}
        </div>
        <ReviewCycleTimeCard
          v-for="item in cycleTimeItems"
          :key="item._id"
          :item="item"
          @closed="onClosed"
        />
      </div>

      <v-table v-else class="review__closed" density="compact">
        <thead>
          <tr>
            <th>Item</th>
            <th>Outcome</th>
            <th>By</th>
            <th>When</th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr v-if="!loading && !items.length">
            <td class="text-medium-emphasis" colspan="5">Nothing closed yet.</td>
          </tr>
          <tr v-for="item in items" :key="item._id">
            <td>
              <span v-if="item.kind === 'device'">{{ item.title }}</span>
              <router-link v-else :to="{ name: 'viewPart', params: { id: item.data.partId } }">
                {{ item.title }}
              </router-link>
              <div v-if="item.part?.description" class="text-body-small text-medium-emphasis">
                {{ [item.part.description, item.part.customer].filter(Boolean).join(' · ') }}
              </div>
            </td>
            <td>
              <v-chip :color="STATUS_COLORS[item.status]" size="small" variant="tonal">
                {{ STATUS_LABELS[item.status] }}
              </v-chip>
              <span class="ml-2">{{ outcome(item) }}</span>
            </td>
            <td>{{ item.resolvedByDisplayName || '—' }}</td>
            <td>{{ item.resolvedAt ? formatWhen(item.resolvedAt) : '—' }}</td>
            <td class="text-right">
              <!-- A device is changed in Settings, Devices rather than reopened. -->
              <v-btn
                v-if="item.kind !== 'device'"
                size="small"
                variant="text"
                @click="reopen(item)"
              >
                Reopen
              </v-btn>
            </td>
          </tr>
        </tbody>
      </v-table>
    </v-card>
  </v-container>
</template>

<script setup lang="ts">
import { DateTime } from 'luxon';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import ReviewCycleTimeCard from '@/components/reviews/ReviewCycleTimeCard.vue';
import ReviewDeviceCard from '@/components/reviews/ReviewDeviceCard.vue';
import ReviewWarnings from '@/components/reviews/ReviewWarnings.vue';
import api from '@/plugins/axios';
import { socket } from '@/plugins/socket';
import { formatCycle } from '@/plugins/utils';
import { toastError, toastSuccess } from '@/plugins/vue-toast-notification';
import { departmentFilterLabel, isDepartmentShown } from '@/state/departmentFilter';
import { openReviewCount, refreshReviewCount } from '@/state/reviews';

const STATUS_LABELS: Record<ReviewStatus, string> = {
  open: 'Open',
  applied: 'Applied',
  dismissed: 'Dismissed',
  resolved: 'Resolved',
};
const STATUS_COLORS: Record<ReviewStatus, string> = {
  open: 'warning',
  applied: 'success',
  dismissed: 'grey',
  resolved: 'info',
};

const tab = ref<'open' | 'closed'>('open');
const items = ref<ReviewItem[]>([]);
/** New devices waiting for approval; the server only sends them to admins. */
const deviceItems = computed(() =>
  items.value.filter((item): item is DeviceReviewItem => item.kind === 'device'),
);
const cycleTimeItems = computed(() =>
  items.value.filter((item): item is CycleTimeReviewItem => item.kind === 'cycle-time'),
);
const warnings = ref<CycleTimeWarning[]>([]);
/** The warnings on machines the app bar's department filter shows. */
const shownWarnings = computed(() =>
  warnings.value.filter((warning) => isDepartmentShown(warning.departmentId)),
);
const hiddenWarningCount = computed(() => warnings.value.length - shownWarnings.value.length);
const emptyText = computed(() =>
  warnings.value.length
    ? "Nothing needs an answer. No ended task's cycle time is off its routing."
    : "Nothing to review. Every machine's cycle time matches its routing.",
);
const loading = ref(false);
const loadError = ref('');
const refreshing = ref(false);

let requestId = 0;

async function load() {
  const id = ++requestId;
  loading.value = true;
  try {
    const { data } = await api.get<ReviewItem[]>('/reviews', { params: { status: tab.value } });
    if (id !== requestId) return;
    items.value = data;
    loadError.value = '';
  } catch {
    if (id === requestId) loadError.value = 'Could not load the reviews.';
  } finally {
    if (id === requestId) loading.value = false;
  }
}

async function loadWarnings() {
  try {
    const { data } = await api.get<ReviewWarnings>('/reviews/warnings');
    warnings.value = data.warnings ?? [];
  } catch {
    // A server older than warnings has none to give; the reviews still load.
    warnings.value = [];
  }
}

function onWarningsChanged(result: ReviewWarnings) {
  warnings.value = result.warnings;
  void refreshReviewCount();
}

function onClosed(closed: ReviewItem) {
  items.value = items.value.filter((item) => item._id !== closed._id);
  void refreshReviewCount();
}

async function refreshNow() {
  refreshing.value = true;
  try {
    const { data } = await api.post<ReviewRefreshResult>('/reviews/refresh');
    const changed = data.created + data.reopened + data.resolved + (data.withdrawn ?? 0);
    const warned = data.warnings ? `${data.warnings} warning${data.warnings === 1 ? '' : 's'}` : '';
    const reviews = changed
      ? `${data.created} new, ${data.reopened} back, ${data.resolved} resolved`
      : 'Nothing new to review';
    toastSuccess(warned ? `${reviews} · ${warned}` : reviews);
    await Promise.all([load(), loadWarnings(), refreshReviewCount()]);
  } catch (error) {
    const body = (error as { response?: { data?: { error?: string; message?: string } } }).response
      ?.data;
    toastError(body?.error ?? body?.message ?? 'Could not read the cycle times.');
  } finally {
    refreshing.value = false;
  }
}

async function reopen(item: ReviewItem) {
  try {
    await api.post(`/reviews/${item._id}/reopen`);
    items.value = items.value.filter((other) => other._id !== item._id);
    void refreshReviewCount();
  } catch {
    toastError('Could not reopen the review.');
  }
}

const DISMISS_REASONS: Record<ReviewDismissReason, string> = {
  'wrong-job': "another job's cycles were counted",
  'one-off': 'both right, a one-off run',
};

/** What was done with a closed review, in a few words. */
function outcome(item: ReviewItem): string {
  if (item.kind === 'device') {
    const { approved, displayName } = item.resolution ?? {};
    if (!approved) return 'blocked';
    return displayName ? `approved as ${displayName}` : 'approved';
  }
  if (item.status === 'resolved') return 'the routing fits now';
  const { minutes, partsPerCount, reason } = item.resolution ?? {};
  if (item.status === 'dismissed') return reason ? DISMISS_REASONS[reason] : '';
  return [
    minutes !== undefined ? `routing ${formatCycle(minutes)} a part` : '',
    partsPerCount !== undefined ? `${partsPerCount} parts per cycle` : '',
  ]
    .filter(Boolean)
    .join(', ');
}

function formatWhen(iso: string): string {
  return DateTime.fromISO(iso).toFormat('LLL d, h:mm a');
}

function onReviewsChanged() {
  void load();
  void loadWarnings();
}

watch(tab, () => {
  items.value = [];
  void load();
});

onMounted(() => {
  void load();
  void loadWarnings();
  socket.on('reviews', onReviewsChanged);
});

onBeforeUnmount(() => {
  socket.off('reviews', onReviewsChanged);
});
</script>

<style scoped>
.review__toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  padding: 16px;
}

.review__list {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 0 16px 16px;
}

.review__section {
  margin-top: 4px;
  font-size: 0.875rem;
  font-weight: 600;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}

.review__hidden {
  display: flex;
  align-items: center;
  gap: 6px;
}

.review__empty {
  padding: 32px 0;
  text-align: center;
}

.review__closed {
  padding: 0 8px 8px;
}
</style>
