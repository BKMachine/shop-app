<template>
  <section aria-labelledby="review-warnings-title" class="review-warnings">
    <header class="review-warnings__head">
      <v-icon color="warning" icon="mdi-alert-outline" size="20" />
      <h2 id="review-warnings-title" class="review-warnings__title">
        Might be wrong on a running task · {{ warnings.length }}
      </h2>
      <span class="review-warnings__note">
        Clears on the next check once it's put right. Left as is, it becomes a review when the task
        ends.
      </span>
    </header>

    <div v-for="warning in warnings" :key="warning.key" class="review-warnings__row">
      <img
        v-if="imageOf(warning)"
        alt=""
        class="review-warnings__thumb"
        decoding="async"
        loading="lazy"
        :src="imageOf(warning)"
        @error="missingImages.add(warning.partId)"
      />
      <MissingImage v-else class="review-warnings__thumb review-warnings__thumb--missing" />

      <div class="review-warnings__text">
        <div class="review-warnings__line">
          <b>{{ warning.machine }}</b>
          on job #{{ warning.job }} ·
          <router-link
            class="review-warnings__part"
            :to="{ name: 'viewPart', params: { id: warning.partId } }"
          >
            {{ warning.part }}
          </router-link>
          {{ opLabel(warning) }}: <b>{{ formatCycle(currentCycle(warning)) }}</b>
          {{ warning.jump ? 'a cycle now' : 'a cycle' }}, {{ routingLabel(warning) }}
        </div>
        <div class="review-warnings__why">{{ why(warning) }}</div>
      </div>

      <div class="review-warnings__actions">
        <v-btn
          v-if="warning.kind === 'off-routing' && warning.suggestedPartsPerCount > 1"
          :loading="busyKey === warning.key"
          size="small"
          :title="`If each cycle makes ${warning.suggestedPartsPerCount} parts, ${opLabel(warning)} fits the routing`"
          variant="tonal"
          @click="setPartsPerCount(warning)"
        >
          Set {{ warning.suggestedPartsPerCount }} parts a cycle
        </v-btn>
        <v-btn color="primary" size="small" :to="jobLink(warning)" variant="text">
          Open job #{{ warning.job }}
        </v-btn>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { DateTime } from 'luxon';
import { reactive, ref } from 'vue';
import type { RouteLocationRaw } from 'vue-router';
import MissingImage from '@/components/MissingImage.vue';
import api from '@/plugins/axios';
import { formatCycle } from '@/plugins/utils';
import { toastError, toastSuccess } from '@/plugins/vue-toast-notification';
import { usePartImagesStore } from '@/stores/part_images_store';

defineProps<{ warnings: CycleTimeWarning[] }>();
const emit = defineEmits<{ changed: [result: ReviewWarnings] }>();

const partImages = usePartImagesStore();
const missingImages = reactive(new Set<string>());
const busyKey = ref('');

function imageOf(warning: CycleTimeWarning): string {
  return missingImages.has(warning.partId) ? '' : partImages.resolve(warning.partId, warning.image);
}

function opLabel(warning: CycleTimeWarning): string {
  return warning.op === null ? warning.operation : `op ${warning.op}`;
}

/** The task's time a cycle as it runs now: since the jump, when it had one. */
function currentCycle(warning: CycleTimeWarning): number {
  return warning.jump?.after ?? warning.minutesPerCount;
}

/** The routing's time for one count, at the task's parts a cycle. */
function routingCycle(warning: CycleTimeWarning): number | null {
  return warning.minutes ? warning.minutes * warning.partsPerCount : null;
}

function routingLabel(warning: CycleTimeWarning): string {
  const cycle = routingCycle(warning);
  if (cycle === null) return 'no routing time';
  return warning.partsPerCount > 1
    ? `routing ${formatCycle(cycle)} for ${warning.partsPerCount} parts`
    : `routing ${formatCycle(cycle)}`;
}

function when(iso: string): string {
  const at = DateTime.fromISO(iso);
  return at.hasSame(DateTime.now(), 'day') ? at.toFormat('h:mm a') : at.toFormat('h:mm a LLL d');
}

function day(iso: string): string {
  const at = DateTime.fromISO(iso);
  return at.hasSame(DateTime.now(), 'day') ? 'today' : at.toFormat('LLL d');
}

function why(warning: CycleTimeWarning): string {
  const moved = `If ${warning.machine} moved to another job, end this task and start the new one.`;
  if (warning.kind === 'jump' && warning.jump) {
    const { before, after, at } = warning.jump;
    return `Its cycle changed from ${formatCycle(before)} to ${formatCycle(after)} at ${when(at)} while this task stayed open. ${moved}`;
  }
  const cycle = routingCycle(warning);
  const times = cycle ? (warning.minutesPerCount / cycle).toFixed(1) : '';
  const since = `Running ${times}× the routing since ${day(warning.firstAt)}.`;
  return warning.suggestedPartsPerCount > 1
    ? `${since} ${moved} If it makes ${warning.suggestedPartsPerCount} a cycle, set that instead.`
    : `${since} ${moved}`;
}

function jobLink(warning: CycleTimeWarning): RouteLocationRaw {
  return warning.jobId
    ? { name: 'viewJob', params: { id: warning.jobId }, query: { tab: 'production' } }
    : { name: 'jobs', query: { jobNumber: String(warning.job) } };
}

async function setPartsPerCount(warning: CycleTimeWarning) {
  busyKey.value = warning.key;
  try {
    const { data } = await api.post<ReviewWarnings>('/reviews/warnings/parts-a-cycle', {
      key: warning.key,
      partsPerCount: warning.suggestedPartsPerCount,
    });
    toastSuccess(
      `Job #${warning.job} on ${warning.machine}: ${warning.suggestedPartsPerCount} parts a cycle`,
    );
    emit('changed', data);
  } catch (error) {
    const body = (error as { response?: { data?: { error?: string; message?: string } } }).response
      ?.data;
    toastError(body?.error ?? body?.message ?? 'Could not set the parts a cycle.');
  } finally {
    busyKey.value = '';
  }
}
</script>

<style scoped>
.review-warnings {
  border: 1px solid rgb(var(--v-theme-warning), 0.45);
  border-radius: 8px;
  background: rgb(var(--v-theme-warning), 0.08);
  overflow: hidden;
}

.review-warnings__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
  padding: 10px 14px;
  border-bottom: 1px solid rgb(var(--v-theme-warning), 0.3);
}

.review-warnings__title {
  font-size: 0.9rem;
  font-weight: 600;
}

.review-warnings__note {
  font-size: 0.8rem;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}

.review-warnings__row {
  display: grid;
  grid-template-columns: 52px minmax(0, 1fr) auto;
  align-items: center;
  gap: 12px;
  padding: 10px 14px;
}

.review-warnings__row + .review-warnings__row {
  border-top: 1px solid rgb(var(--v-theme-warning), 0.2);
}

.review-warnings__thumb {
  width: 52px;
  height: 36px;
  border-radius: 4px;
  background: rgb(var(--v-theme-surface));
  object-fit: contain;
}

.review-warnings__thumb--missing {
  padding: 4px;
}

.review-warnings__line {
  font-size: 0.875rem;
}

.review-warnings__part {
  color: inherit;
  text-decoration: none;
}

.review-warnings__part:hover,
.review-warnings__part:focus-visible {
  text-decoration: underline;
}

.review-warnings__why {
  font-size: 0.8rem;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}

.review-warnings__actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 4px;
}

@media (max-width: 600px) {
  .review-warnings__row {
    grid-template-columns: 52px minmax(0, 1fr);
  }

  .review-warnings__actions {
    grid-column: 2;
    justify-content: flex-start;
  }
}
</style>
