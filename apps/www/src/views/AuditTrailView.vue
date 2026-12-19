<template>
  <v-container>
    <div class="audit-panel">
      <div class="audit-toolbar">
        <div>
          <div class="audit-title">Live Audit Trail</div>
          <div class="audit-subtitle">
            Recent database changes across inventory and administrative records.
          </div>
        </div>
      </div>

      <div v-if="loading && audits.length === 0" class="audit-state">Loading audit trail...</div>
      <div v-else-if="!loading && audits.length === 0" class="audit-state">
        No recent audited changes.
      </div>

      <div v-else class="audit-layout">
        <v-infinite-scroll
          class="audit-scroll"
          :height="700"
          :items="audits"
          mode="intersect"
          @load="loadMore"
        >
          <div class="audit-list">
            <template v-for="audit in audits" :key="audit._id">
              <v-card
                class="audit-card"
                :class="[
                  getEntityThemeClass(audit.type),
                  `audit-card-${getAction(audit)}`,
                  { 'audit-card-selected': selectedAudit?._id === audit._id },
                ]"
                variant="outlined"
                @click="selectAudit(audit._id)"
              >
                <v-card-text class="audit-card__content">
                  <div class="audit-card__header">
                    <div class="audit-card__identity">
                      <div class="audit-icon" :class="getEntityThemeClass(audit.type)">
                        <v-icon :icon="getEntityIcon(audit.type)" size="18" />
                      </div>
                      <v-img
                        v-if="getAuditImageUrl(audit)"
                        class="audit-preview"
                        contain
                        :src="getAuditImageUrl(audit)"
                      />
                      <div class="audit-title-block">
                        <div class="audit-headline-row">
                          <div class="audit-headline">{{ getHeadline(audit) }}</div>
                          <v-btn
                            v-if="getAuditRoute(audit)"
                            class="audit-link-btn"
                            icon
                            size="x-small"
                            title="Open item"
                            :to="getAuditRoute(audit)"
                            variant="text"
                            @click.stop
                          >
                            <v-icon icon="mdi-open-in-new" size="16" />
                          </v-btn>
                        </div>
                      </div>
                    </div>

                    <div class="audit-card__meta">
                      <div class="audit-meta-line">
                        <span
                          v-if="getDeviceIcon(audit.device)"
                          :class="['device-indicator', `device-indicator-${getDeviceType(audit.device)}`]"
                        >
                          <v-icon :icon="getDeviceIcon(audit.device)" size="14" />
                          <v-tooltip activator="parent" location="top" open-delay="250">
                            {{ getDeviceName(audit.device) }}
                          </v-tooltip>
                        </span>
                        <span>{{ getDeviceName(audit.device) }}</span>
                      </div>
                      <div class="audit-meta-line">
                        <span :title="formatFullTimestamp(audit.timestamp)">
                          {{ formatTimestamp(audit.timestamp) }}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div class="audit-summary">
                    <v-chip
                      v-if="audit.mergedCount && audit.mergedCount > 1"
                      class="audit-change audit-change-merged"
                      density="comfortable"
                      size="small"
                      variant="tonal"
                    >
                      {{ audit.mergedCount }}
                      audits merged
                    </v-chip>
                    <v-chip
                      v-for="change in summarizeAudit(audit)"
                      :key="change.key"
                      class="audit-change"
                      density="comfortable"
                      size="small"
                      variant="tonal"
                    >
                      {{ change.label }}
                    </v-chip>
                  </div>

                  <div v-if="summarizeAudit(audit).length === 0" class="audit-empty-summary">
                    Structural change recorded.
                  </div>
                </v-card-text>
              </v-card>
            </template>
          </div>

          <template #empty> <div class="audit-scroll-state">All caught up.</div> </template>

          <template #loading>
            <div class="audit-scroll-state">Loading more audits...</div>
          </template>
        </v-infinite-scroll>

        <v-card v-if="selectedAudit" class="audit-detail-panel" variant="outlined">
          <v-card-text class="audit-detail-panel__content">
            <div class="audit-detail-panel__header">
              <div>
                <div class="audit-detail-panel__headline">{{ getHeadline(selectedAudit) }}</div>
                <div class="audit-detail-panel__meta">
                  <span>{{ getDeviceName(selectedAudit.device) }}</span>
                  <span>{{ formatFullTimestamp(selectedAudit.timestamp) }}</span>
                </div>
              </div>
              <v-btn
                v-if="getAuditRoute(selectedAudit)"
                class="audit-link-btn"
                icon
                size="small"
                title="Open item"
                :to="getAuditRoute(selectedAudit)"
                variant="text"
              >
                <v-icon icon="mdi-open-in-new" size="18" />
              </v-btn>
            </div>

            <div class="audit-detail-summary">
              <v-chip
                v-if="selectedAudit.mergedCount && selectedAudit.mergedCount > 1"
                class="audit-change audit-change-merged"
                density="compact"
                size="small"
                variant="tonal"
              >
                {{ selectedAudit.mergedCount }}
                audits merged
              </v-chip>
              <v-chip
                v-for="change in summarizeAudit(selectedAudit)"
                :key="change.key"
                class="audit-change"
                density="comfortable"
                size="small"
                variant="tonal"
              >
                {{ change.label }}
              </v-chip>
            </div>

            <div class="audit-changes">
              <div class="audit-changes__row audit-changes__row--head">
                <span>Field</span>
                <template v-if="selectedAction === 'updated'">
                  <span>Before</span>
                  <span>After</span>
                </template>
                <span v-else class="audit-changes__span">
                  {{ selectedAction === 'created' ? 'Value' : 'Last value' }}
                </span>
              </div>
              <div
                v-for="row in selectedFieldRows"
                :key="row.key"
                class="audit-changes__row"
                :class="`audit-changes__row--${row.state}`"
              >
                <span class="audit-changes__field">
                  {{ row.label }}
                  <span v-if="row.recalculated" class="audit-changes__note">recalculated</span>
                </span>
                <template v-if="selectedAction === 'updated'">
                  <span class="audit-changes__before">{{ row.before }}</span>
                  <span class="audit-changes__after">{{ row.after }}</span>
                </template>
                <span v-else class="audit-changes__span">
                  {{ selectedAction === 'created' ? row.after : row.before }}
                </span>
              </div>
              <div v-if="selectedFieldRows.length === 0" class="audit-changes__empty">
                No field changes to show.
              </div>
            </div>

            <div>
              <v-btn
                class="audit-raw-toggle"
                density="comfortable"
                :prepend-icon="showRawRecord ? 'mdi-chevron-up' : 'mdi-chevron-down'"
                size="small"
                variant="text"
                @click="showRawRecord = !showRawRecord"
              >
                {{ showRawRecord ? 'Hide full record' : 'Show full record' }}
              </v-btn>
            </div>

            <div v-if="showRawRecord" class="audit-json-grid">
              <div>
                <div class="audit-detail-title">Before</div>
                <div class="audit-json">
                  <div
                    v-for="(line, index) in getJsonLines(selectedAudit, 'before')"
                    :key="`before-${selectedAudit._id}-${index}`"
                    class="audit-json-line"
                    :class="getJsonLineClass(line)"
                  >
                    {{ line.text }}
                  </div>
                </div>
              </div>
              <div>
                <div class="audit-detail-title">After</div>
                <div class="audit-json">
                  <div
                    v-for="(line, index) in getJsonLines(selectedAudit, 'after')"
                    :key="`after-${selectedAudit._id}-${index}`"
                    class="audit-json-line"
                    :class="getJsonLineClass(line)"
                  >
                    {{ line.text }}
                  </div>
                </div>
              </div>
            </div>
          </v-card-text>
        </v-card>
      </div>
    </div>
  </v-container>
</template>

<script setup lang="ts">
import { DateTime } from 'luxon';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { RouteLocationRaw } from 'vue-router';
import {
  collectRecordNames,
  getAuditFieldRows,
  humanizeKey,
  isHiddenAuditField,
  isRecalculatedAuditField,
  sameValue,
} from '@/lib/audit_diff';
import { getDeviceIcon, getDeviceName, getDeviceType } from '@/lib/device';
import { useRecordImages } from '@/lib/recordImages';
import { uiIcons } from '@/lib/uiIcons';
import api from '@/plugins/axios';
import { socket } from '@/plugins/socket';
import useNowStore from '@/stores/now';

const images = useRecordImages();

type AuditChange = {
  key: string;
  label: string;
};

type AuditDiffRow = {
  key: string;
  before: string;
  after: string;
  state: 'unchanged' | 'changed' | 'added' | 'removed';
};

type AuditJsonLine = {
  text: string;
  state: AuditDiffRow['state'] | 'plain';
};

type AuditFeedResponse = {
  items: Audit[];
  hasMore: boolean;
};

type InfiniteScrollDoneStatus = 'ok' | 'empty' | 'loading' | 'error';

const PAGE_SIZE = 20;
const audits = ref<Audit[]>([]);
const loading = ref(false);
const loadingMore = ref(false);
const hasMore = ref(true);
const selectedAuditId = ref<string | null>(null);
const nowStore = useNowStore();
const selectedAudit = computed(() =>
  audits.value.find((audit) => audit._id === selectedAuditId.value),
);
const showRawRecord = ref(false);
/** Names for ids that only appear as ids in audits (departments, suppliers...). */
const lookupNames = ref(new Map<string, string>());
const recordNames = computed(() => {
  const names = collectRecordNames(audits.value);
  for (const [id, name] of lookupNames.value) {
    if (!names.has(id)) names.set(id, name);
  }
  return names;
});
const selectedAction = computed(() =>
  selectedAudit.value ? getAction(selectedAudit.value) : 'updated',
);
const selectedFieldRows = computed(() =>
  selectedAudit.value ? getAuditFieldRows(selectedAudit.value, recordNames.value) : [],
);

watch(selectedAuditId, () => {
  showRawRecord.value = false;
});

onMounted(() => {
  refreshAudits();
  loadLookupNames();
  socket.on('audit', refreshAudits);
});

onBeforeUnmount(() => {
  socket.off('audit', refreshAudits);
});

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

async function refreshAudits() {
  loading.value = true;
  try {
    const response = await api.post<AuditFeedResponse>('/audits', {
      limit: PAGE_SIZE,
      offset: 0,
    });
    audits.value = response.data.items;
    hasMore.value = response.data.hasMore;
    syncSelectedAudit();
  } finally {
    loading.value = false;
  }
}

async function loadMore({ done }: { done: (status: InfiniteScrollDoneStatus) => void }) {
  if (loading.value || loadingMore.value) {
    done('loading');
    return;
  }

  if (!hasMore.value) {
    done('empty');
    return;
  }

  loadingMore.value = true;
  try {
    const response = await api.post<AuditFeedResponse>('/audits', {
      limit: PAGE_SIZE,
      offset: audits.value.length,
    });

    if (response.data.items.length > 0) {
      audits.value = [...audits.value, ...response.data.items];
    }

    hasMore.value = response.data.hasMore;
    syncSelectedAudit();
    done(response.data.hasMore ? 'ok' : 'empty');
  } catch {
    done('error');
  } finally {
    loadingMore.value = false;
  }
}

function selectAudit(auditId: string) {
  selectedAuditId.value = auditId;
}

function syncSelectedAudit() {
  if (audits.value.length === 0) {
    selectedAuditId.value = null;
    return;
  }

  const hasSelection = audits.value.some((audit) => audit._id === selectedAuditId.value);
  if (!hasSelection) {
    selectedAuditId.value = audits.value[0]?._id ?? null;
  }
}

function getAction(audit: Audit) {
  if (!audit.old && audit.new) return 'created';
  if (audit.old && !audit.new) return 'deleted';
  return 'updated';
}

function getEntityLabel(type: Audit['type']) {
  const labels: Record<Audit['type'], string> = {
    tool: 'Tool',
    material: 'Material',
    part: 'Part',
    job: 'Job',
    shipment: 'Shipment',
    image: 'Image',
    document: 'Document',
    customer: 'Customer',
    supplier: 'Supplier',
    shipper: 'Shipper',
    vendor: 'Vendor',
    report: 'Email Report',
    part_note: 'Part Note',
    schedule: 'Schedule',
  };

  return labels[type] ?? type;
}

function getEntityIcon(type: Audit['type']) {
  return uiIcons[type] ?? 'mdi-database-edit-outline';
}

function getEntityThemeClass(type: Audit['type']) {
  return `audit-theme-${type}`;
}

function formatTimestamp(timestamp: string) {
  const dateTime = DateTime.fromISO(timestamp);
  if (!dateTime.isValid) return timestamp;

  return (
    dateTime.toRelative({
      base: DateTime.fromJSDate(nowStore.now),
    }) ?? formatFullTimestamp(timestamp)
  );
}

function formatFullTimestamp(timestamp: string) {
  const dateTime = DateTime.fromISO(timestamp);
  if (!dateTime.isValid) return timestamp;
  return dateTime.toLocaleString(DateTime.DATETIME_FULL_WITH_SECONDS);
}

function summarizeAudit(audit: Audit) {
  return describeAudit(audit).slice(0, 5);
}

function describeAudit(audit: Audit): AuditChange[] {
  const action = getAction(audit);
  const oldValue = normalizeRecord(audit.old);
  const newValue = normalizeRecord(audit.new);

  if (action === 'created') {
    return dedupeAuditChanges(
      Object.keys(newValue)
        .filter(
          (key) =>
            !isHiddenAuditField(audit.type, key) &&
            !isRecalculatedAuditField(key) &&
            !isEmptyValue(newValue[key]),
        )
        .map((key) => ({
          key,
          label: describeFieldChange(key, undefined, newValue[key]),
        })),
    );
  }

  if (action === 'deleted') {
    return dedupeAuditChanges(
      Object.keys(oldValue)
        .filter(
          (key) =>
            !isHiddenAuditField(audit.type, key) &&
            !isRecalculatedAuditField(key) &&
            !isEmptyValue(oldValue[key]),
        )
        .map((key) => ({
          key,
          label: describeFieldChange(key, oldValue[key], undefined),
        })),
    );
  }

  const keys = Array.from(new Set([...Object.keys(oldValue), ...Object.keys(newValue)]));

  return dedupeAuditChanges(
    keys
      .filter((key) => !isMetaField(key) && !isHiddenAuditField(audit.type, key))
      .filter((key) => !sameValue(oldValue[key], newValue[key]))
      .map((key) => ({
        key,
        label: describeFieldChange(key, oldValue[key], newValue[key]),
      })),
  );
}

function getHeadline(audit: Audit) {
  const subject = getAuditSubject(audit);
  const action = getAction(audit);

  if (action === 'created') return `${subject} was added`;
  if (action === 'deleted') return `${subject} was removed`;

  return `${subject} was updated`;
}

const OBJECT_ID = /^[0-9a-f]{24}$/i;

function getAuditSubject(audit: Audit) {
  const record = normalizeRecord(audit.new ?? audit.old);
  // A job's `part` is the part's id, so a job is named by its number.
  const jobNumber = record.jobNumber;
  if (audit.type === 'job' && (typeof jobNumber === 'number' || typeof jobNumber === 'string')) {
    return `Job #${jobNumber}`;
  }
  const name = ['originalName', 'filename', 'description', 'name', 'email', 'part', 'text']
    .map((key) => getStringField(record, key))
    .find((value) => value && !OBJECT_ID.test(value));
  return name || getEntityLabel(audit.type);
}

/** A picture for every kind of record, so the list reads at a glance; '' when there is none. */
function getAuditImageUrl(audit: Audit) {
  for (const value of [audit.new, audit.old]) {
    const record = normalizeRecord(value);
    const field = (key: string) => getStringField(record, key);
    const image = auditRecordImage(audit.type, field);
    if (image) return image;
  }
  return '';
}

function auditRecordImage(type: Audit['type'], field: (key: string) => string): string {
  switch (type) {
    case 'image':
      return field('relPath') ? `/images/${field('relPath')}` : '';
    case 'document':
      return field('entityType') === 'part' ? images.part(field('entityId')) : '';
    case 'part':
      return images.part(field('_id'), field('img'));
    case 'part_note':
      return images.part(field('partId'));
    case 'job':
      return images.part(field('part'));
    case 'schedule':
      return images.job(field('job'));
    case 'tool':
      return images.tool(field('img'), field('vendor'));
    case 'material':
      return images.supplier(field('supplier'));
    case 'shipment':
      return images.customer(field('customer'));
    default:
      return field('logo') || field('img');
  }
}

function getAuditRoute(audit: Audit): RouteLocationRaw | undefined {
  const record = normalizeRecord(audit.new ?? audit.old);
  const id = typeof record._id === 'string' ? record._id : undefined;
  const entityType = getStringField(record, 'entityType');
  const entityId = getStringField(record, 'entityId');

  if (audit.type === 'shipment') return { name: 'shipments' };
  if (!id) return undefined;
  if (audit.type === 'tool') return { name: 'viewTool', params: { id } };
  if (audit.type === 'part') return { name: 'viewPart', params: { id } };
  if ((audit.type === 'image' || audit.type === 'document') && entityType === 'part' && entityId) {
    return { name: 'viewPart', params: { id: entityId } };
  }

  return undefined;
}

function normalizeRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }

  return value as Record<string, unknown>;
}

function getStringField(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  return typeof value === 'string' ? value : '';
}

function dedupeAuditChanges(changes: AuditChange[]) {
  const seen = new Set<string>();
  return changes.filter((change) => {
    if (seen.has(change.label)) return false;
    seen.add(change.label);
    return true;
  });
}

function isMetaField(key: string) {
  return ['_id', '__v', 'createdAt', 'updatedAt'].includes(key);
}

function isEmptyValue(value: unknown) {
  return value === null || value === undefined || value === '';
}

function describeFieldChange(key: string, oldValue: unknown, newValue: unknown) {
  if (isRecalculatedAuditField(key)) {
    const before = normalizeRecord(oldValue);
    const after = normalizeRecord(newValue);
    return before.shopRate !== after.shopRate ? 'Shop rate recalculated' : 'Recalculated';
  }

  if (key === 'img') {
    if (isEmptyValue(oldValue) && !isEmptyValue(newValue)) {
      return 'Added the Main image';
    }

    if (!isEmptyValue(oldValue) && isEmptyValue(newValue)) {
      return 'Removed the Main image';
    }

    return 'Updated the Main image';
  }

  if (key === 'onOrder' && typeof newValue === 'boolean') {
    return newValue ? 'Flagged for reorder' : 'Restocked';
  }

  if (isImageField(key)) {
    if (isEmptyValue(oldValue) && !isEmptyValue(newValue)) {
      return 'Added an image';
    }

    if (!isEmptyValue(oldValue) && isEmptyValue(newValue)) {
      return 'Removed an image';
    }

    return 'Updated an image';
  }

  if (typeof oldValue === 'number' && typeof newValue === 'number') {
    const delta = newValue - oldValue;
    if (delta !== 0) {
      return `Changed ${humanizeKey(key).toLowerCase()} from ${oldValue} to ${newValue}`;
    }
  }

  if (Array.isArray(oldValue) && Array.isArray(newValue)) {
    return `Updated ${humanizeKey(key).toLowerCase()}`;
  }

  if (isEmptyValue(oldValue) && !isEmptyValue(newValue)) {
    const label = humanizeKey(key).toLowerCase();
    return `Added ${indefiniteArticle(label)} ${label}`;
  }

  if (!isEmptyValue(oldValue) && isEmptyValue(newValue)) {
    const label = humanizeKey(key).toLowerCase();
    return `Removed ${indefiniteArticle(label)} ${label}`;
  }

  return `Updated ${humanizeKey(key).toLowerCase()}`;
}

function isImageField(key: string) {
  return ['img', 'image', 'photo', 'logo', 'imageIds', 'images'].includes(key);
}

function indefiniteArticle(value: string) {
  return /^[aeiou]/i.test(value) ? 'an' : 'a';
}

function getDiffRows(audit: Audit): AuditDiffRow[] {
  const oldValue = normalizeRecord(audit.old);
  const newValue = normalizeRecord(audit.new);
  const keys = Array.from(new Set([...Object.keys(oldValue), ...Object.keys(newValue)]));
  const orderedKeys = keys.filter((key) => !isMetaField(key)).sort((a, b) => a.localeCompare(b));

  if (orderedKeys.length === 0) {
    return [{ key: 'value', before: 'None', after: 'None', state: 'unchanged' }];
  }

  return orderedKeys.map((key) => {
    const beforeValue = oldValue[key];
    const afterValue = newValue[key];
    let state: AuditDiffRow['state'] = 'unchanged';

    if (isEmptyValue(beforeValue) && !isEmptyValue(afterValue)) {
      state = 'added';
    } else if (!isEmptyValue(beforeValue) && isEmptyValue(afterValue)) {
      state = 'removed';
    } else if (!sameValue(beforeValue, afterValue)) {
      state = 'changed';
    }

    return {
      key,
      before: formatDiffValue(beforeValue),
      after: formatDiffValue(afterValue),
      state,
    };
  });
}

function formatDiffValue(value: unknown) {
  if (value === null || value === undefined || value === '') return 'None';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value, null, 2);
}

function getJsonLines(audit: Audit, side: 'before' | 'after'): AuditJsonLine[] {
  const value = side === 'before' ? audit.old : audit.new;
  if (value === null || value === undefined) {
    return [{ text: 'None', state: 'plain' }];
  }

  const stateByKey = new Map(getDiffRows(audit).map((row) => [row.key, row.state]));
  const lines = JSON.stringify(value, null, 2)?.split('\n') ?? ['None'];
  let activeKey: string | null = null;

  return lines.map((text) => {
    const topLevelKeyMatch = text.match(/^ {2}"([^"]+)":/);
    if (topLevelKeyMatch) {
      activeKey = topLevelKeyMatch[1] ?? null;
    }

    const state = activeKey ? (stateByKey.get(activeKey) ?? 'plain') : 'plain';

    if (side === 'before' && state === 'added') {
      return { text, state: 'plain' };
    }

    if (side === 'after' && state === 'removed') {
      return { text, state: 'plain' };
    }

    return { text, state };
  });
}

function getJsonLineClass(line: AuditJsonLine) {
  return line.state === 'plain' ? '' : `audit-json-line-${line.state}`;
}
</script>

<style scoped>
.audit-panel {
  --audit-ink: #243447;
  --audit-muted: #66778a;
  --audit-card-bg: #ffffff;
  --audit-card-border: #0f1720;
  --audit-hover-shadow: rgba(15, 23, 32, 0.08);
  --audit-state-border: #d5dde7;
  --audit-state-bg: linear-gradient(180deg, #fbfcfe 0%, #f5f8fc 100%);
  --audit-detail-border: #dce6f0;
  --audit-detail-bg: linear-gradient(180deg, #fbfdff 0%, #f4f8fc 100%);
  --audit-merged-bg: rgba(41, 128, 185, 0.14);
  --audit-merged-ink: #1f5f8d;
  --audit-json-border: transparent;
  --audit-device: #7890ab;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.v-theme--dark .audit-panel {
  --audit-ink: #e3ebf3;
  --audit-muted: #97a8ba;
  --audit-card-bg: rgb(var(--v-theme-surface));
  --audit-card-border: rgba(255, 255, 255, 0.14);
  --audit-hover-shadow: rgba(0, 0, 0, 0.4);
  --audit-state-border: rgba(255, 255, 255, 0.16);
  --audit-state-bg: rgb(var(--v-theme-surface));
  --audit-detail-border: rgba(255, 255, 255, 0.12);
  --audit-detail-bg: rgb(var(--v-theme-surface));
  --audit-merged-bg: rgba(100, 181, 246, 0.18);
  --audit-merged-ink: #9fd0f5;
  --audit-json-border: rgba(255, 255, 255, 0.08);
  --audit-device: #8fa6c0;
}

.audit-toolbar {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  align-items: center;
  padding: 4px 4px 8px;
}

.audit-title {
  font-size: 18px;
  font-weight: 700;
  color: var(--audit-ink);
}

.audit-subtitle {
  color: var(--audit-muted);
  font-size: 13px;
}

.audit-state {
  padding: 20px;
  border-radius: 14px;
  border: 1px dashed var(--audit-state-border);
  color: var(--audit-muted);
  background: var(--audit-state-bg);
}

.audit-layout {
  display: grid;
  grid-template-columns: minmax(360px, 0.95fr) minmax(420px, 1.05fr);
  gap: 14px;
  align-items: start;
}

.audit-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-right: 8px;
  box-sizing: border-box;
}

.audit-scroll {
  width: 100%;
  padding-right: 6px;
  box-sizing: border-box;
  scrollbar-gutter: stable;
}

.audit-card {
  position: relative;
  border-radius: 16px;
  border: 1px solid var(--audit-card-border);
  overflow: hidden;
  background-color: var(--audit-card-bg);
  cursor: pointer;
  transition:
    transform 0.14s ease,
    box-shadow 0.14s ease,
    border-color 0.14s ease;
}

.audit-card:hover {
  transform: translateY(-1px);
  box-shadow: 0 10px 24px var(--audit-hover-shadow);
}

.audit-card-selected {
  border-color: var(--audit-theme-color, #45617c);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--audit-theme-color, #45617c) 20%, transparent);
}

.audit-card::before {
  content: "";
  position: absolute;
  inset: 0 0 auto 0;
  height: 84px;
  border-radius: inherit;
  background: linear-gradient(
    180deg,
    color-mix(in srgb, var(--audit-theme-color, #7890ab) 34%, var(--audit-card-bg)) 0%,
    color-mix(in srgb, var(--audit-theme-color, #7890ab) 12%, transparent) 48%,
    transparent 100%
  );
  pointer-events: none;
}

.audit-card__content {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 12px;
}

.audit-card__header {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  align-items: center;
}

.audit-card__identity {
  display: flex;
  gap: 10px;
  align-items: center;
  min-width: 0;
  flex: 1 1 auto;
}

.audit-icon {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: white;
  flex-shrink: 0;
}

.audit-preview {
  width: 38px;
  height: 38px;
  min-width: 38px;
  max-width: 38px;
  border-radius: 12px;
  flex: 0 0 38px;
  overflow: hidden;
  border: 1px solid rgba(112, 132, 153, 0.2);
  background: rgba(255, 255, 255, 0.72);
  box-shadow: 0 6px 14px var(--audit-hover-shadow);
}

.audit-title-block {
  min-width: 0;
  display: flex;
  align-items: center;
  flex: 1 1 auto;
}

.audit-headline-row {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}

.audit-theme-tool {
  --audit-theme-color: #1e88e5;
  --audit-theme-soft: rgba(30, 136, 229, 0.12);
}

.audit-theme-part {
  --audit-theme-color: #26a69a;
  --audit-theme-soft: rgba(38, 166, 154, 0.12);
}

.audit-theme-shipment {
  --audit-theme-color: #2e7d32;
  --audit-theme-soft: rgba(46, 125, 50, 0.12);
}

.audit-theme-image {
  --audit-theme-color: #00897b;
  --audit-theme-soft: rgba(0, 137, 123, 0.12);
}

.audit-theme-document {
  --audit-theme-color: #6d4c41;
  --audit-theme-soft: rgba(109, 76, 65, 0.12);
}

.audit-theme-material {
  --audit-theme-color: #7e57c2;
  --audit-theme-soft: rgba(126, 87, 194, 0.12);
}

.audit-theme-customer {
  --audit-theme-color: #fb8c00;
  --audit-theme-soft: rgba(251, 140, 0, 0.12);
}

.audit-theme-supplier {
  --audit-theme-color: #43a047;
  --audit-theme-soft: rgba(67, 160, 71, 0.12);
}

.audit-theme-shipper {
  --audit-theme-color: #00897b;
  --audit-theme-soft: rgba(0, 137, 123, 0.12);
}

.audit-theme-vendor {
  --audit-theme-color: #8e24aa;
  --audit-theme-soft: rgba(142, 36, 170, 0.12);
}

.audit-theme-report {
  --audit-theme-color: #546e7a;
  --audit-theme-soft: rgba(84, 110, 122, 0.12);
}

.audit-theme-part_note {
  --audit-theme-color: #ef6c00;
  --audit-theme-soft: rgba(239, 108, 0, 0.12);
}

.audit-theme-job {
  --audit-theme-color: #ad1457;
  --audit-theme-soft: rgba(173, 20, 87, 0.12);
}

.audit-theme-schedule {
  --audit-theme-color: #3949ab;
  --audit-theme-soft: rgba(57, 73, 171, 0.12);
}

.audit-card.audit-theme-tool,
.audit-card.audit-theme-part,
.audit-card.audit-theme-shipment,
.audit-card.audit-theme-image,
.audit-card.audit-theme-document,
.audit-card.audit-theme-material,
.audit-card.audit-theme-customer,
.audit-card.audit-theme-supplier,
.audit-card.audit-theme-shipper,
.audit-card.audit-theme-vendor,
.audit-card.audit-theme-report,
.audit-card.audit-theme-part_note,
.audit-card.audit-theme-job,
.audit-card.audit-theme-schedule {
  background-image: linear-gradient(180deg, var(--audit-theme-soft) 0%, transparent 56px);
}

.audit-icon.audit-theme-tool,
.audit-icon.audit-theme-part,
.audit-icon.audit-theme-shipment,
.audit-icon.audit-theme-image,
.audit-icon.audit-theme-document,
.audit-icon.audit-theme-material,
.audit-icon.audit-theme-customer,
.audit-icon.audit-theme-supplier,
.audit-icon.audit-theme-shipper,
.audit-icon.audit-theme-vendor,
.audit-icon.audit-theme-report,
.audit-icon.audit-theme-part_note,
.audit-icon.audit-theme-job,
.audit-icon.audit-theme-schedule {
  background: var(--audit-theme-color);
  box-shadow: inset 0 -8px 16px rgba(15, 23, 32, 0.18);
}

.audit-headline {
  font-size: 13px;
  font-weight: 600;
  color: var(--audit-ink);
  line-height: 1.25;
  min-width: 0;
}

.audit-link-btn {
  flex-shrink: 0;
}

.audit-card__meta {
  text-align: right;
  color: var(--audit-muted);
  font-size: 11px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  justify-content: center;
  min-width: max-content;
}

.audit-meta-line {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 4px;
}

.audit-summary {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.audit-change {
  max-width: 100%;
}

.audit-change-merged {
  background: var(--audit-merged-bg);
  color: var(--audit-merged-ink);
}

.audit-empty-summary {
  font-size: 12px;
  color: var(--audit-muted);
}

.audit-detail-panel {
  position: sticky;
  top: 0;
  border-radius: 18px;
  border: 1px solid var(--audit-detail-border);
  background: var(--audit-detail-bg);
}

.audit-detail-panel__content {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 16px;
}

.audit-detail-panel__header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
}

.audit-detail-panel__headline {
  font-size: 16px;
  font-weight: 700;
  color: var(--audit-ink);
  line-height: 1.3;
}

.audit-detail-panel__meta {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 12px;
  margin-top: 4px;
  color: var(--audit-muted);
  font-size: 12px;
}

.audit-detail-summary {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.audit-detail-title {
  font-size: 12px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--audit-muted);
  margin-bottom: 8px;
}

.audit-changes {
  border: 1px solid var(--audit-json-border);
  border-radius: 12px;
  overflow: hidden;
  font-size: 13px;
}

.audit-changes__row {
  display: grid;
  grid-template-columns: minmax(120px, 1fr) minmax(0, 1.2fr) minmax(0, 1.2fr);
  gap: 12px;
  padding: 7px 12px;
  border-top: 1px solid var(--audit-json-border);
  align-items: baseline;
}

.audit-changes__row--head {
  border-top: 0;
  font-size: 12px;
  font-weight: 700;
  color: var(--audit-muted);
  background: rgba(var(--v-theme-on-surface), 0.04);
}

.audit-changes__span {
  grid-column: span 2;
  white-space: pre-wrap;
  word-break: break-word;
}

.audit-changes__field {
  font-weight: 600;
}

.audit-changes__note {
  margin-left: 4px;
  font-size: 11px;
  font-weight: 500;
  color: var(--audit-muted);
}

.audit-changes__before,
.audit-changes__after {
  white-space: pre-wrap;
  word-break: break-word;
}

.audit-changes__before {
  color: var(--audit-muted);
}

.audit-changes__row--removed .audit-changes__before,
.audit-changes__row--removed .audit-changes__span {
  text-decoration: line-through;
}

.audit-changes__empty {
  padding: 10px 12px;
  color: var(--audit-muted);
}

.audit-raw-toggle {
  margin-left: -8px;
  color: var(--audit-muted);
}

.audit-json-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.audit-json {
  margin: 0;
  padding: 12px;
  border-radius: 12px;
  background: #0f1720;
  border: 1px solid var(--audit-json-border);
  color: #d9e5f2;
  font-size: 12px;
  line-height: 1.45;
  overflow: auto;
  min-height: 120px;
  display: flex;
  flex-direction: column;
  font-family:
    ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New",
    monospace;
}

.audit-json-line {
  white-space: pre-wrap;
  word-break: break-word;
  padding: 0 6px;
  margin: 0 -6px;
  border-radius: 6px;
}

.audit-json-line-changed {
  background: rgba(33, 150, 243, 0.16);
}

.audit-json-line-added {
  background: rgba(76, 175, 80, 0.16);
}

.audit-json-line-removed {
  background: rgba(239, 83, 80, 0.16);
}

.device-indicator {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--audit-device);
  width: 16px;
  height: 16px;
  cursor: help;
}

.audit-scroll-state {
  padding: 12px;
  text-align: center;
  color: var(--audit-muted);
  font-size: 13px;
}

@media (max-width: 900px) {
  .audit-layout {
    grid-template-columns: 1fr;
  }

  .audit-detail-panel {
    position: static;
  }

  .audit-card__header {
    flex-direction: column;
  }

  .audit-card__meta {
    text-align: left;
  }

  .audit-meta-line {
    justify-content: flex-start;
  }

  .audit-json-grid {
    grid-template-columns: 1fr;
  }
}
</style>
