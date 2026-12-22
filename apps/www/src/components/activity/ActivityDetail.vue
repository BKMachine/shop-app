<template>
  <div class="activity-detail" :style="{ '--activity-color': activityColor(row.type, isDark) }">
    <div class="activity-detail__top">
      <div class="activity-detail__thumb">
        <!-- A rolled-up row is many records, so no one photo stands for it. -->
        <img v-if="first.image && row.events.length === 1" alt="" :src="first.image" />
        <v-icon v-else :icon="entityIcon(row.type)" size="24" />
      </div>
      <div class="activity-detail__heading">
        <div class="activity-detail__title">{{ title }}</div>
        <div class="activity-detail__meta">{{ row.device }} · {{ formatWhen(row.time) }}</div>
      </div>
      <v-btn
        v-if="closable"
        aria-label="Close"
        icon="mdi-close"
        size="small"
        variant="text"
        @click="emit('close')"
      />
    </div>

    <div v-if="first.verb && row.kind !== 'schedule'" class="activity-detail__verb">
      <v-icon
        v-if="row.kind === 'edit'"
        class="activity-detail__admin"
        icon="mdi-shield-account-outline"
        size="16"
        title="Shown with Every change"
      />
      {{ first.verb }}
      <span
        v-for="fact in first.facts"
        :key="fact.text"
        :class="['activity-fact', fact.tone && `activity-fact--${fact.tone}`]"
      >
        {{ fact.text }}
      </span>
    </div>

    <!-- A rolled-up row lists what's in it; a click opens one on its own. -->
    <div v-if="row.events.length > 1" class="activity-detail__list">
      <button
        v-for="event in row.events"
        :key="event.id"
        class="activity-detail__item"
        type="button"
        @click="emit('pick', event)"
      >
        <span class="activity-detail__time">{{ formatTime(event.time) }}</span>
        <span>{{ row.kind === 'schedule' ? event.line : event.subject }}</span>
      </button>
    </div>

    <template v-else>
      <div class="activity-detail__changes">
        <div class="activity-detail__row activity-detail__row--head">
          <span>Field</span>
          <template v-if="action === 'updated'">
            <span>Before</span>
            <span>After</span>
          </template>
          <span v-else class="activity-detail__span">
            {{ action === 'created' ? 'Value' : 'Last value' }}
          </span>
        </div>
        <div
          v-for="field in fieldRows"
          :key="field.key"
          :class="['activity-detail__row', `activity-detail__row--${field.state}`]"
        >
          <span class="activity-detail__field">{{ field.label }}</span>
          <template v-if="action === 'updated'">
            <span class="activity-detail__before" :title="field.before">{{ field.before }}</span>
            <span class="activity-detail__after" :title="field.after">{{ field.after }}</span>
          </template>
          <span v-else class="activity-detail__span">
            {{ action === 'created' ? field.after : field.before }}
          </span>
        </div>
        <div v-if="!fieldRows.length" class="activity-detail__empty">No field changes to show.</div>
      </div>

      <v-btn
        v-if="isAdmin"
        class="activity-detail__raw-toggle"
        density="comfortable"
        :prepend-icon="showRaw ? 'mdi-chevron-up' : 'mdi-chevron-down'"
        size="small"
        variant="text"
        @click="showRaw = !showRaw"
      >
        {{ showRaw ? 'Hide full record' : 'Show full record' }}
      </v-btn>
      <div v-if="showRaw" class="activity-detail__raw">
        <div v-for="side in rawSides" :key="side" class="activity-detail__raw-side">
          <div class="activity-detail__raw-label">{{ side === 'before' ? 'Before' : 'After' }}</div>
          <pre><span
            v-for="(line, index) in auditJsonLines(first.audit, side)"
            :key="index"
            :class="line.state === 'plain' ? '' : `activity-detail__json--${line.state}`"
          >{{ line.text }}
</span></pre>
        </div>
      </div>
    </template>

    <v-btn
      v-if="route"
      class="activity-detail__open"
      color="primary"
      prepend-icon="mdi-open-in-new"
      size="small"
      :to="route"
      variant="outlined"
    >
      Open {{ openLabel }}
    </v-btn>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useTheme } from 'vuetify';
import {
  type ActivityEvent,
  type ActivityRow,
  activityColor,
  auditAction,
  auditJsonLines,
  auditRoute,
  entityIcon,
  pluralOf,
} from '@/lib/activityFeed';
import { getAuditFieldRows } from '@/lib/audit_diff';

const props = defineProps<{
  row: ActivityRow;
  recordNames: Map<string, string>;
  isAdmin: boolean;
  closable?: boolean;
}>();

const emit = defineEmits<{ close: []; pick: [event: ActivityEvent] }>();

const theme = useTheme();
const isDark = computed(() => theme.current.value.dark);

const showRaw = ref(false);
watch(
  () => props.row.id,
  () => {
    showRaw.value = false;
  },
);

const first = computed(() => props.row.events[0] as ActivityEvent);
const action = computed(() => auditAction(first.value.audit));
const fieldRows = computed(() => getAuditFieldRows(first.value.audit, props.recordNames));
const rawSides = computed<('before' | 'after')[]>(() =>
  action.value === 'created'
    ? ['after']
    : action.value === 'deleted'
      ? ['before']
      : ['before', 'after'],
);

const title = computed(() => {
  const count = props.row.events.length;
  if (props.row.kind === 'schedule')
    return count === 1 ? first.value.line : `Schedule · ${count} changes`;
  return count === 1 ? first.value.subject : `${count} ${pluralOf(props.row.type)}`;
});

// A rolled-up row opens its record only when every change in it is to the same one.
const route = computed(() => {
  const ids = new Set(props.row.events.map((event) => JSON.stringify(auditRoute(event.audit))));
  return ids.size === 1 ? auditRoute(first.value.audit) : undefined;
});

const openLabel = computed(() => {
  const type = props.row.type === 'schedule' ? 'job' : props.row.type;
  return type.replace('_', ' ');
});

function formatTime(date: Date): string {
  return date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

function formatWhen(date: Date): string {
  return date.toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}
</script>

<style scoped>
.activity-detail {
  padding: 16px;
  border: 1px solid rgba(var(--v-theme-on-surface), 0.09);
  border-top: 3px solid var(--activity-color);
  border-radius: 10px;
  background: rgb(var(--v-theme-surface));
}

.activity-detail__top {
  display: flex;
  align-items: center;
  gap: 12px;
}

.activity-detail__thumb {
  display: grid;
  flex: none;
  place-items: center;
  width: 56px;
  height: 56px;
  overflow: hidden;
  border: 1px solid rgba(var(--v-theme-on-surface), 0.09);
  border-radius: 8px;
  background: #fff;
}

/* No photo: the same tinted icon tile as the feed. */
.activity-detail__thumb:not(:has(img)) {
  background: color-mix(in srgb, var(--activity-color) 14%, transparent);
  color: color-mix(in srgb, var(--activity-color) 70%, rgb(var(--v-theme-on-surface)));
}

.activity-detail__thumb img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.activity-detail__heading {
  flex: 1;
  min-width: 0;
}

.activity-detail__title {
  font-size: 1rem;
  font-weight: 600;
  line-height: 1.3;
  overflow-wrap: anywhere;
}

.activity-detail__meta {
  margin-top: 2px;
  font-size: 0.8125rem;
  opacity: 0.65;
}

.activity-detail__verb {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin: 14px 0 4px;
  font-size: 0.875rem;
}

.activity-fact {
  padding: 0 7px;
  border-radius: 9px;
  background: rgba(var(--v-theme-on-surface), 0.06);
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

.activity-detail__admin {
  opacity: 0.6;
}

.activity-detail__list {
  display: grid;
  margin-top: 12px;
  font-size: 0.8125rem;
}

.activity-detail__item {
  border: 0;
  background: none;
  cursor: pointer;
  font: inherit;
  display: flex;
  gap: 8px;
  padding: 5px 4px;
  border-top: 1px solid rgba(var(--v-theme-on-surface), 0.07);
  color: inherit;
  text-align: left;
}

.activity-detail__item:hover {
  background: rgba(var(--v-theme-on-surface), 0.04);
}

.activity-detail__time {
  flex: none;
  width: 64px;
  font-variant-numeric: tabular-nums;
  opacity: 0.6;
}

.activity-detail__changes {
  margin-top: 12px;
  font-size: 0.8125rem;
}

.activity-detail__row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr);
  gap: 8px;
  padding: 6px 0;
  border-top: 1px solid rgba(var(--v-theme-on-surface), 0.07);
  font-variant-numeric: tabular-nums;
}

.activity-detail__row > span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.activity-detail__row--head {
  border-top: 0;
  font-size: 0.75rem;
  opacity: 0.6;
}

.activity-detail__span {
  grid-column: span 2;
}

.activity-detail__field {
  opacity: 0.75;
}

.activity-detail__after {
  font-weight: 600;
}

.activity-detail__row--added .activity-detail__after {
  color: rgb(var(--v-theme-success));
}

.activity-detail__row--removed .activity-detail__before {
  color: rgb(var(--v-theme-error));
  text-decoration: line-through;
}

.activity-detail__empty {
  padding: 8px 0;
  opacity: 0.6;
}

.activity-detail__raw-toggle {
  margin: 8px 0 0 -8px;
}

.activity-detail__raw {
  display: grid;
  gap: 8px;
  margin-top: 4px;
}

.activity-detail__raw-label {
  margin-bottom: 2px;
  font-size: 0.75rem;
  opacity: 0.6;
}

.activity-detail__raw pre {
  max-height: 260px;
  overflow: auto;
  padding: 8px;
  border-radius: 6px;
  background: rgba(var(--v-theme-on-surface), 0.04);
  font-size: 0.6875rem;
  line-height: 1.45;
}

.activity-detail__json--changed {
  background: rgba(var(--v-theme-warning), 0.18);
}

.activity-detail__json--added {
  background: rgba(var(--v-theme-success), 0.16);
}

.activity-detail__json--removed {
  background: rgba(var(--v-theme-error), 0.14);
}

.activity-detail__open {
  margin-top: 14px;
}
</style>
