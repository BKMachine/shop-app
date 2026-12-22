<template>
  <v-container class="activity">
    <div class="activity__head">
      <div>
        <h1 class="activity__title">Activity</h1>
        <div class="activity__subtitle">
          {{
            every ? 'Every recorded change, newest first' : 'What changed in the shop, newest first'
          }}
        </div>
      </div>
      <div class="activity__tools">
        <v-text-field
          v-model="searchInput"
          class="activity__search"
          clearable
          density="compact"
          hide-details
          placeholder="Search jobs, parts, tools"
          prepend-inner-icon="mdi-magnify"
          variant="outlined"
        />
        <v-select
          v-model="deviceId"
          class="activity__device"
          clearable
          density="compact"
          hide-details
          item-title="name"
          item-value="id"
          :items="deviceOptions"
          placeholder="Any device"
          prepend-inner-icon="mdi-devices"
          variant="outlined"
        />
        <v-switch
          v-if="isAdmin"
          v-model="every"
          class="activity__every"
          color="primary"
          density="compact"
          hide-details
          inset
          title="Adds every recorded change: edits to parts, tools, customers and the rest"
        >
          <template #label>
            <v-icon class="mr-1" icon="mdi-shield-account-outline" size="18" />
            Every change
          </template>
        </v-switch>
      </div>
    </div>

    <div class="activity__filters">
      <v-chip
        v-for="filter in FILTERS"
        :key="filter.value ?? 'all'"
        :color="kind === filter.value ? 'primary' : undefined"
        size="small"
        :variant="kind === filter.value ? 'tonal' : 'outlined'"
        @click="kind = filter.value"
      >
        <v-icon
          v-if="filter.type"
          class="activity__type"
          :icon="entityIcon(filter.type)"
          size="16"
          start
          :style="{ '--activity-color': activityColor(filter.type, isDark) }"
        />
        {{ filter.title }}
      </v-chip>
    </div>

    <div class="activity__body">
      <div class="activity__feed">
        <div v-if="loading && !rows.length" class="activity__state">
          <BkLogoSpinner :size="64" />
        </div>
        <div v-else-if="loadError && !rows.length" class="activity__state text-error">
          {{ loadError }}
        </div>
        <div v-else-if="!rows.length" class="activity__state text-medium-emphasis">
          {{ emptyText }}
        </div>

        <section v-for="day in days" :key="day.key">
          <div class="activity__day">
            {{ day.label }}<span v-if="day.date" class="activity__day-date">{{ day.date }}</span>
          </div>
          <div class="activity__rows">
            <div
              v-for="row in day.rows"
              :key="row.id"
              :class="[
                'activity-row',
                {
                  'activity-row--edit': row.kind === 'edit',
                  'activity-row--recent': isRecent(row),
                  'activity-row--selected': selected?.id === row.id,
                },
              ]"
              role="button"
              :style="{ '--activity-color': activityColor(row.type, isDark) }"
              tabindex="0"
              @click="select(row)"
              @keydown.enter.prevent="select(row)"
              @keydown.space.prevent="select(row)"
            >
              <div :class="['activity-row__time', { 'activity-row__time--recent': isRecent(row) }]">
                {{ formatTime(row.time) }}
              </div>
              <!-- Beside a photo only: with none, the tile itself is the type's icon. -->
              <div class="activity-row__type">
                <v-icon
                  v-if="photos(row).length"
                  class="activity__type"
                  :icon="entityIcon(row.type)"
                  size="18"
                />
              </div>
              <div class="activity-row__thumb">
                <div v-if="photos(row).length > 1" class="activity-row__stack">
                  <img v-for="photo in photos(row)" :key="photo" alt="" :src="photo" />
                </div>
                <img v-else-if="photos(row).length" alt="" :src="photos(row)[0]" />
                <div v-else class="activity-row__icon">
                  <v-icon :icon="entityIcon(row.type)" size="22" />
                </div>
              </div>

              <div class="activity-row__text">
                <div class="activity-row__line">
                  <b>{{ headline(row) }}</b>
                  <span v-if="secondary(row)" class="activity-row__detail">{{
                    secondary(row)
                  }}</span>
                </div>
                <div class="activity-row__sub">
                  <v-icon
                    v-if="row.kind === 'edit'"
                    class="activity-row__admin"
                    icon="mdi-shield-account-outline"
                    size="15"
                    title="Shown with Every change"
                  />
                  <template v-if="row.kind === 'schedule'">
                    <span class="activity-row__verb">{{ scheduleSummary(row) }}</span>
                  </template>
                  <template v-else>
                    <span class="activity-row__verb">{{ row.events[0]?.verb }}</span>
                    <span
                      v-for="fact in row.events[0]?.facts"
                      :key="fact.text"
                      :class="['activity-fact', fact.tone && `activity-fact--${fact.tone}`]"
                    >
                      {{ fact.text }}
                    </span>
                  </template>
                  <button
                    v-if="row.events.length > 1"
                    class="activity-row__expand"
                    type="button"
                    @click.stop="toggleOpen(row.id)"
                  >
                    <v-icon
                      :icon="open.has(row.id) ? 'mdi-chevron-up' : 'mdi-chevron-down'"
                      size="16"
                    />
                    {{
                      open.has(row.id)
                        ? 'Hide'
                        : row.kind === 'schedule'
                          ? 'Show changes'
                          : 'Show all'
                    }}
                  </button>
                </div>
                <div v-if="open.has(row.id)" class="activity-row__list">
                  <div v-for="event in row.events" :key="event.id">
                    <span>{{ formatTime(event.time) }}</span>
                    {{ row.kind === 'schedule' ? event.line : event.subject }}
                  </div>
                </div>
                <div class="activity-row__meta-narrow">
                  {{ formatTime(row.time) }} · {{ row.device }}
                </div>
              </div>

              <div class="activity-row__device">
                <v-icon :icon="deviceIconOf(row)" size="15" />
                {{ row.device }}
              </div>
            </div>
          </div>
        </section>

        <div ref="sentinel" class="activity__more">
          <v-progress-circular v-if="loadingMore" indeterminate size="20" width="2" />
          <span v-else-if="rows.length && !hasMore" class="text-medium-emphasis">
            That's everything recorded.
          </span>
        </div>
      </div>

      <!-- Lines up with the first day's rows, not its heading. -->
      <aside v-if="wide" class="activity__aside">
        <ActivityDetail
          v-if="selected"
          :is-admin="isAdmin"
          :record-names="recordNames"
          :row="selected"
          @pick="pickEvent"
        />
        <div v-else class="activity__hint">
          <v-icon icon="mdi-gesture-tap" size="28" />
          <div>Pick a change to see what it changed.</div>
        </div>
      </aside>
    </div>

    <v-dialog
      v-if="!wide"
      max-width="520"
      :model-value="Boolean(selected)"
      scrollable
      @update:model-value="selected = null"
    >
      <ActivityDetail
        v-if="selected"
        closable
        :is-admin="isAdmin"
        :record-names="recordNames"
        :row="selected"
        @close="selected = null"
        @pick="pickEvent"
      />
    </v-dialog>
  </v-container>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useDisplay, useTheme } from 'vuetify';
import ActivityDetail from '@/components/activity/ActivityDetail.vue';
import BkLogoSpinner from '@/components/BkLogoSpinner.vue';
import {
  type ActivityEvent,
  type ActivityRow,
  activityColor,
  entityIcon,
  pluralOf,
  rollUpActivity,
  toActivityEvent,
} from '@/lib/activityFeed';
import { collectRecordNames } from '@/lib/audit_diff';
import { getDeviceIcon } from '@/lib/device';
import { useRecordImages } from '@/lib/recordImages';
import api from '@/plugins/axios';
import { socket } from '@/plugins/socket';
import { isAdmin } from '@/state/device';

const FILTERS: { title: string; value: ActivityKind | null; type?: Audit['type'] }[] = [
  { title: 'All', value: null },
  { title: 'Tools', value: 'tools', type: 'tool' },
  { title: 'Parts', value: 'parts', type: 'part' },
  { title: 'Jobs', value: 'jobs', type: 'job' },
  { title: 'Schedule', value: 'schedule', type: 'schedule' },
];
const PAGE_SIZE = 40;
const EVERY_STORAGE_KEY = 'activity-every-change';
const RECENT_MS = 60 * 60 * 1000;

const images = useRecordImages();

/** Up to three different photos of what a row changed; schedule rows show the parts moved. */
function photos(row: ActivityRow): string[] {
  return [...new Set(row.events.map((event) => event.image).filter(Boolean))].slice(0, 3);
}

const display = useDisplay();
const theme = useTheme();
const isDark = computed(() => theme.current.value.dark);
const wide = computed(() => display.width.value >= 1100);

const audits = ref<Audit[]>([]);
const hasMore = ref(true);
const loading = ref(false);
const loadingMore = ref(false);
const loadError = ref('');
const kind = ref<ActivityKind | null>(null);
const deviceId = ref<string | null>(null);
const searchInput = ref<string | null>('');
const search = ref('');
// Remembered on this device, so an admin who wants every change keeps it.
const every = ref(window.localStorage.getItem(EVERY_STORAGE_KEY) === 'true');
const selected = ref<ActivityRow | null>(null);
const open = ref(new Set<string>());
const sentinel = ref<HTMLElement | null>(null);
const now = ref(Date.now());
/** Devices seen in the feed, for the device filter: there's no list of them for every device. */
const devicesSeen = ref(new Map<string, string>());
/** Names for ids that only appear as ids in audits (departments, suppliers...). */
const lookupNames = ref(new Map<string, string>());

let requestId = 0;
let searchTimer: ReturnType<typeof setTimeout> | undefined;
let clockTimer: ReturnType<typeof setInterval> | undefined;
let observer: IntersectionObserver | undefined;

const showEvery = computed(() => isAdmin.value && every.value);
const events = computed<ActivityEvent[]>(() =>
  audits.value.map((audit) => toActivityEvent(audit, images)),
);
const rows = computed(() => rollUpActivity(events.value));

const days = computed(() => {
  const list: { key: string; label: string; date: string; rows: ActivityRow[] }[] = [];
  for (const row of rows.value) {
    const key = row.time.toDateString();
    let day = list[list.length - 1];
    if (!day || day.key !== key) {
      day = { key, ...dayLabel(row.time), rows: [] };
      list.push(day);
    }
    day.rows.push(row);
  }
  return list;
});

const deviceOptions = computed(() =>
  [...devicesSeen.value.entries()]
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name)),
);

const recordNames = computed(() => {
  const names = collectRecordNames(audits.value);
  for (const [id, name] of lookupNames.value) if (!names.has(id)) names.set(id, name);
  return names;
});

const emptyText = computed(() =>
  search.value || deviceId.value || kind.value
    ? 'Nothing matches these filters.'
    : 'Nothing has been recorded yet.',
);

function dayLabel(date: Date): { label: string; date: string } {
  const start = (value: Date) =>
    new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const daysAgo = Math.round((start(new Date(now.value)) - start(date)) / 86_400_000);
  const full = date.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });
  if (daysAgo === 0) return { label: 'Today', date: full };
  if (daysAgo === 1) return { label: 'Yesterday', date: full };
  return { label: full, date: '' };
}

function formatTime(date: Date): string {
  return date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

function isRecent(row: ActivityRow): boolean {
  return now.value - row.time.getTime() < RECENT_MS;
}

function headline(row: ActivityRow): string {
  const count = row.events.length;
  if (row.kind === 'schedule') return 'Schedule';
  if (count > 1) return `${count} ${pluralOf(row.type)}`;
  return row.events[0]?.subject ?? '';
}

function secondary(row: ActivityRow): string {
  const count = row.events.length;
  if (row.kind === 'schedule') return count === 1 ? '1 change' : `${count} changes`;
  if (count > 1) {
    const names = row.events
      .slice(0, 3)
      .map((event) => event.subject)
      .join(', ');
    return count > 3 ? `${names}…` : names;
  }
  return row.events[0]?.detail ?? '';
}

function scheduleSummary(row: ActivityRow): string {
  if (row.events.length === 1) return row.events[0]?.line ?? '';
  const machines = [...new Set(row.events.map((event) => event.machine).filter(Boolean))];
  return machines.length > 4
    ? `${machines.slice(0, 4).join(', ')} and ${machines.length - 4} more`
    : machines.join(', ');
}

function deviceIconOf(row: ActivityRow): string {
  return getDeviceIcon(row.events[0]?.audit.device) ?? 'mdi-devices';
}

function toggleOpen(id: string) {
  const next = new Set(open.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  open.value = next;
}

function select(row: ActivityRow) {
  selected.value = selected.value?.id === row.id ? null : row;
}

/** Opens one change from a rolled-up row on its own. */
function pickEvent(event: ActivityEvent) {
  selected.value = {
    id: event.id,
    type: event.type,
    kind: event.kind,
    time: event.time,
    device: event.device,
    events: [event],
  };
}

function rememberDevices(items: Audit[]) {
  const seen = new Map(devicesSeen.value);
  for (const audit of items) {
    const device = audit.device as Audit['device'] | string | null;
    if (device && typeof device === 'object' && device._id && device.displayName) {
      seen.set(String(device._id), device.displayName);
    }
  }
  devicesSeen.value = seen;
}

function query(offset: number, limit = PAGE_SIZE): ActivityFeedQuery {
  return {
    every: showEvery.value,
    ...(kind.value ? { kind: kind.value } : {}),
    ...(deviceId.value ? { deviceId: deviceId.value } : {}),
    ...(search.value ? { search: search.value } : {}),
    limit,
    offset,
  };
}

/** Loads the feed from the top, for new filters or, quietly, for a change just made. */
async function reload(quiet = false) {
  const id = ++requestId;
  if (!quiet) {
    loading.value = true;
    audits.value = [];
    selected.value = null;
  }
  loadError.value = '';
  // A quiet reload keeps what's already shown, up to a few pages.
  const limit = quiet ? Math.min(Math.max(audits.value.length, PAGE_SIZE), 100) : PAGE_SIZE;
  try {
    const { data } = await api.post<ActivityFeedPage>('/audits/feed', query(0, limit));
    if (id !== requestId) return;
    audits.value = data.items;
    hasMore.value = data.hasMore;
    rememberDevices(data.items);
    if (selected.value) {
      const kept = rows.value.find((row) => row.id === selected.value?.id);
      selected.value = kept ?? selected.value;
    }
  } catch (error) {
    if (id !== requestId) return;
    console.warn('Unable to load the activity.', error);
    loadError.value = 'Could not load the activity.';
  } finally {
    if (id === requestId) {
      loading.value = false;
      void fillView();
    }
  }
}

/** Loads further pages while the end of the feed is in view, so a short page never stalls it. */
async function fillView() {
  await nextTick();
  const top = sentinel.value?.getBoundingClientRect().top ?? Infinity;
  if (hasMore.value && top < window.innerHeight + 400) void loadMore();
}

async function loadMore() {
  if (loading.value || loadingMore.value || !hasMore.value || !audits.value.length) return;
  const id = requestId;
  loadingMore.value = true;
  try {
    const { data } = await api.post<ActivityFeedPage>('/audits/feed', query(audits.value.length));
    if (id !== requestId) return;
    const known = new Set(audits.value.map((audit) => audit._id));
    audits.value = [...audits.value, ...data.items.filter((audit) => !known.has(audit._id))];
    hasMore.value = data.hasMore;
    rememberDevices(data.items);
  } catch (error) {
    console.warn('Unable to load more activity.', error);
    hasMore.value = false;
  } finally {
    loadingMore.value = false;
  }
  if (id === requestId) void fillView();
}

async function loadLookupNames() {
  const sources = ['/departments', '/customers', '/suppliers', '/shippers'];
  const results = await Promise.allSettled(
    sources.map((url) => api.get<{ _id: string; name: string }[]>(url)),
  );
  const names = new Map<string, string>();
  for (const result of results) {
    // Names are a nicety; a list that fails to load leaves its ids as they are.
    if (result.status !== 'fulfilled') continue;
    for (const record of result.value.data) names.set(record._id, record.name);
  }
  lookupNames.value = names;
}

function onAudit() {
  void reload(true);
}

watch(searchInput, (value) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    search.value = (value ?? '').trim();
  }, 300);
});

watch(every, (value) => {
  window.localStorage.setItem(EVERY_STORAGE_KEY, String(value));
});

watch([kind, deviceId, search, showEvery], () => {
  void reload();
});

onMounted(() => {
  void reload();
  void loadLookupNames();
  socket.on('audit', onAudit);
  clockTimer = setInterval(() => {
    now.value = Date.now();
  }, 30_000);
  observer = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) void loadMore();
    },
    { rootMargin: '400px' },
  );
  if (sentinel.value) observer.observe(sentinel.value);
});

onBeforeUnmount(() => {
  socket.off('audit', onAudit);
  clearTimeout(searchTimer);
  clearInterval(clockTimer);
  observer?.disconnect();
});
</script>

<style scoped>
.activity {
  padding-top: 20px;
  padding-bottom: 40px;
}

.activity__head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
}

.activity__title {
  font-size: 1.5rem;
  font-weight: 600;
  line-height: 1.2;
}

.activity__subtitle {
  margin-top: 2px;
  font-size: 0.875rem;
  opacity: 0.65;
}

.activity__tools {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.activity__search {
  width: 260px;
}

.activity__device {
  width: 200px;
}

.activity__every {
  flex: none;
  margin-left: 4px;
}

.activity__filters {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 16px 0 4px;
}

/* Toward the text colour, so thin icon strokes read in both themes. */
.activity__type,
.activity-row__icon {
  color: color-mix(in srgb, var(--activity-color) 70%, rgb(var(--v-theme-on-surface)));
}

.activity__body {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 380px;
  gap: 20px;
  align-items: start;
}

.activity__feed {
  min-width: 0;
}

.activity__state {
  display: grid;
  place-items: center;
  padding: 64px 16px;
  text-align: center;
}

/* The day heading's height is also the side panel's offset, so the two line up. */
.activity__day {
  position: sticky;
  top: 64px;
  z-index: 1;
  display: flex;
  align-items: flex-end;
  height: var(--activity-day-height);
  padding-bottom: 6px;
  background: rgb(var(--v-theme-background));
  font-size: 0.8125rem;
  font-weight: 600;
}

.activity {
  --activity-day-height: 40px;
}

.activity__day-date {
  margin-left: 6px;
  font-weight: 400;
  opacity: 0.65;
}

.activity__rows {
  overflow: hidden;
  border: 1px solid rgba(var(--v-theme-on-surface), 0.09);
  border-radius: 10px;
  background: rgb(var(--v-theme-surface));
}

.activity-row {
  display: grid;
  grid-template-columns: 64px 18px 44px minmax(0, 1fr) auto;
  column-gap: 12px;
  align-items: center;
  padding: 9px 16px 9px 8px;
  border-top: 1px solid rgba(var(--v-theme-on-surface), 0.09);
  cursor: pointer;
}

.activity-row:first-child {
  border-top: 0;
}

.activity-row:hover {
  background: rgba(var(--v-theme-on-surface), 0.03);
}

.activity-row:focus-visible {
  outline: 2px solid rgb(var(--v-theme-primary));
  outline-offset: -2px;
}

/* In the last hour: a faint tint and a thin bar, lighter than a selected row. */
.activity-row--recent {
  background: rgba(var(--v-theme-primary), 0.04);
  box-shadow: inset 2px 0 0 rgba(var(--v-theme-primary), 0.45);
}

.activity-row--recent:hover {
  background: rgba(var(--v-theme-primary), 0.06);
}

.activity-row--selected,
.activity-row--selected:hover {
  background: rgba(var(--v-theme-primary), 0.07);
  box-shadow: inset 3px 0 0 rgb(var(--v-theme-primary));
}

.activity-row__time {
  font-size: 0.8125rem;
  font-variant-numeric: tabular-nums;
  opacity: 0.65;
  text-align: right;
}

.activity-row__time--recent {
  color: rgb(var(--v-theme-primary));
  font-weight: 600;
  opacity: 1;
}

.activity-row__type {
  display: grid;
  place-items: center;
}

.activity-row__thumb {
  width: 44px;
  height: 44px;
}

.activity-row__thumb > img {
  width: 44px;
  height: 44px;
  border: 1px solid rgba(var(--v-theme-on-surface), 0.09);
  border-radius: 8px;
  background: #fff;
  object-fit: contain;
}

.activity-row__icon {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--activity-color) 14%, transparent);
}

.activity-row__stack {
  position: relative;
  width: 44px;
  height: 44px;
}

.activity-row__stack img {
  position: absolute;
  width: 32px;
  height: 32px;
  border-radius: 6px;
  background: #fff;
  box-shadow:
    0 0 0 1px rgba(var(--v-theme-on-surface), 0.12),
    0 0 0 2px rgb(var(--v-theme-surface));
  object-fit: contain;
}

.activity-row__stack img:nth-child(2) {
  top: 6px;
  left: 6px;
}

.activity-row__stack img:nth-child(3) {
  top: 12px;
  left: 12px;
}

.activity-row__text {
  min-width: 0;
}

.activity-row__line {
  display: flex;
  align-items: baseline;
  gap: 8px;
  overflow: hidden;
  font-size: 0.9375rem;
  white-space: nowrap;
}

.activity-row__line b {
  overflow: hidden;
  font-weight: 600;
  text-overflow: ellipsis;
}

.activity-row__detail {
  overflow: hidden;
  font-size: 0.8125rem;
  opacity: 0.65;
  text-overflow: ellipsis;
}

.activity-row__sub {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-top: 2px;
  font-size: 0.8125rem;
  color: rgba(var(--v-theme-on-surface), 0.65);
}

.activity-row__verb {
  color: rgba(var(--v-theme-on-surface), 0.85);
}

.activity-row--edit .activity-row__line b,
.activity-row--edit .activity-row__verb {
  color: rgba(var(--v-theme-on-surface), 0.65);
  font-weight: 500;
}

.activity-row__admin {
  opacity: 0.7;
}

.activity-fact {
  padding: 0 7px;
  border-radius: 9px;
  background: rgba(var(--v-theme-on-surface), 0.06);
  color: rgba(var(--v-theme-on-surface), 0.75);
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
  line-height: 18px;
}

.activity-fact--down {
  background: rgba(var(--v-theme-error), 0.12);
  color: color-mix(in srgb, rgb(var(--v-theme-error)) 72%, rgb(var(--v-theme-on-surface)));
  font-weight: 600;
}

.activity-fact--up {
  background: rgba(var(--v-theme-success), 0.14);
  color: color-mix(in srgb, rgb(var(--v-theme-success)) 64%, rgb(var(--v-theme-on-surface)));
  font-weight: 600;
}

.activity-fact--cost {
  background: rgba(var(--v-theme-info), 0.12);
  color: color-mix(in srgb, rgb(var(--v-theme-info)) 72%, rgb(var(--v-theme-on-surface)));
}

.activity-row__expand {
  padding: 0;
  border: 0;
  background: none;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  color: rgb(var(--v-theme-primary));
  font-size: 0.8125rem;
}

.activity-row__list {
  display: grid;
  gap: 3px;
  margin-top: 6px;
  font-size: 0.8125rem;
}

.activity-row__list span {
  display: inline-block;
  width: 64px;
  font-variant-numeric: tabular-nums;
  opacity: 0.6;
}

.activity-row__meta-narrow {
  display: none;
}

.activity-row__device {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 0.8125rem;
  opacity: 0.65;
  white-space: nowrap;
}

.activity__more {
  display: grid;
  place-items: center;
  min-height: 48px;
  font-size: 0.8125rem;
}

.activity__aside {
  position: sticky;
  top: 80px;
  margin-top: var(--activity-day-height);
}

.activity__hint {
  display: grid;
  place-items: center;
  gap: 8px;
  padding: 40px 16px;
  border: 1px solid rgba(var(--v-theme-on-surface), 0.09);
  border-radius: 10px;
  background: rgb(var(--v-theme-surface));
  opacity: 0.7;
  text-align: center;
}

/* A 1080p screen and up has room for a wider panel, so long values read whole. */
@media (min-width: 1600px) {
  .activity__body {
    grid-template-columns: minmax(0, 3fr) minmax(380px, 2fr);
  }
}

@media (max-width: 1099px) {
  .activity__body {
    grid-template-columns: minmax(0, 1fr);
  }
}

/* A phone: the time and device move under the text, so the text keeps the width. */
@media (max-width: 600px) {
  .activity__tools,
  .activity__search,
  .activity__device {
    width: 100%;
  }

  .activity-row {
    grid-template-columns: 18px 44px minmax(0, 1fr);
    column-gap: 10px;
    padding: 9px 12px;
  }

  .activity-row__time,
  .activity-row__device {
    display: none;
  }

  .activity-row__meta-narrow {
    display: block;
    margin-top: 2px;
    font-size: 0.75rem;
    opacity: 0.6;
  }
}
</style>
