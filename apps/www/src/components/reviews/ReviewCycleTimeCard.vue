<template>
  <v-card class="review-card" rounded="lg" variant="outlined">
    <div class="review-card__top">
      <router-link
        class="review-card__thumb-link"
        :title="`Open ${partName}`"
        :to="{ name: 'viewPart', params: { id: data.partId } }"
      >
        <img
          v-if="imageSrc"
          alt=""
          class="review-card__thumb"
          decoding="async"
          loading="lazy"
          :src="imageSrc"
          @error="imageMissing = true"
          @mouseenter="showPreview"
          @mouseleave="preview = null"
        />
        <MissingImage v-else class="review-card__thumb review-card__thumb--missing" />
      </router-link>

      <div class="review-card__summary">
        <div class="review-card__head">
          <div class="review-card__title">
            <div class="review-card__name">
              <router-link :to="{ name: 'viewPart', params: { id: data.partId } }">
                {{ partName }}
              </router-link>
              <span v-if="part?.revision" class="review-card__muted"> Rev {{ part.revision }}</span>
              <span class="review-card__muted"> · {{ opLabel }}</span>
            </div>
            <div v-if="part" class="review-card__meta">{{ partLine }}</div>
            <div v-else class="review-card__meta text-warning">The part is gone</div>
            <div class="review-card__meta">{{ whereLine }}</div>
          </div>
          <v-chip
            class="review-card__verdict"
            :color="data.fit === 'missing' ? 'info' : 'warning'"
            size="small"
            variant="tonal"
          >
            {{ verdict }}
          </v-chip>
        </div>

        <!-- The machine's time a cycle against the routing's, to scale; a dashed outline shows the
             routing as the chosen answer would leave it. -->
        <div :aria-label="barsLabel" class="review-card__bars" role="img">
          <div class="review-card__bar-label">Machine</div>
          <div class="review-card__scale">
            <div
              class="review-card__bar review-card__bar--machine"
              :style="{ width: share(data.minutesPerCount) }"
            />
          </div>
          <div class="review-card__figure">
            <b>{{ formatCycle(data.minutesPerCount) }}</b>
            a cycle
            <span class="review-card__aside">
              · half the cycles {{ formatCycle(data.low) }}–{{ formatCycle(data.high) }}
            </span>
          </div>

          <div class="review-card__bar-label">Routing</div>
          <div class="review-card__scale">
            <div
              v-if="routingCycle"
              class="review-card__bar review-card__bar--routing"
              :style="{ width: share(routingCycle) }"
            >
              <span v-for="index in data.partsPerCount" :key="index" class="review-card__segment" />
            </div>
            <div
              v-if="proposedCycle"
              class="review-card__ghost"
              :style="{ width: share(proposedCycle) }"
            />
          </div>
          <div class="review-card__figure">
            <template v-if="routingCycle">
              <b>{{ formatCycle(routingCycle) }}</b> {{ routingLabel }}
            </template>
            <template v-else>No time</template>
            <span v-if="proposedLabel" class="review-card__proposed"> → {{ proposedLabel }}</span>
          </div>
        </div>
      </div>
    </div>

    <div class="review-card__decide">
      <div class="review-card__question">Why doesn't it match?</div>
      <v-radio-group v-model="answer" class="review-card__answers" hide-details>
        <div
          :class="['review-card__answer', { 'review-card__answer--on': answer === 'routing' }]"
          @focusin="answer = 'routing'"
        >
          <v-radio color="primary" density="compact" value="routing">
            <template #label>
              <span class="review-card__answer-body">
                <b>The routing time is wrong.</b>
                <span>Set {{ opShort }} to</span>
                <span class="review-card__pair">
                  <v-text-field
                    v-model="minutesInput"
                    aria-label="Routing time a part"
                    class="review-card__input"
                    density="compact"
                    hide-details
                    placeholder="m:ss"
                    variant="outlined"
                  />
                  <span>a part</span>
                </span>
                <span v-if="likely === 'routing'" class="review-card__likely">Likely</span>
              </span>
            </template>
          </v-radio>
        </div>

        <div
          :class="['review-card__answer', { 'review-card__answer--on': answer === 'parts' }]"
          @focusin="answer = 'parts'"
        >
          <v-radio color="primary" density="compact" value="parts">
            <template #label>
              <span class="review-card__answer-body">
                <b>Each cycle makes more than one part.</b>
                <span>{{ jobsRan }}</span>
                <span class="review-card__pair">
                  <v-number-input
                    v-model="partsInput"
                    aria-label="Parts per cycle"
                    class="review-card__stepper"
                    control-variant="split"
                    density="compact"
                    hide-details
                    :max="1000"
                    :min="2"
                    variant="outlined"
                  />
                  <span>parts per cycle,</span>
                </span>
                <span>{{ formatCycle(perPartAtParts) }} a part</span>
                <span v-if="data.minutes" :class="partsFit ? 'text-success' : 'text-warning'">
                  {{ partsFit ? 'fits the routing' : 'still off the routing' }}
                </span>
                <span v-if="likely === 'parts'" class="review-card__likely">Likely</span>
                <!-- A plain checkbox: Vuetify's would join the answers' radio group. -->
                <span v-if="data.minutes && !partsFit" class="review-card__also">
                  <input
                    :id="`${item._id}-also`"
                    v-model="alsoSetMinutes"
                    class="review-card__also-box"
                    type="checkbox"
                  />
                  <span @click.prevent="alsoSetMinutes = !alsoSetMinutes">
                    and set the routing to {{ formatCycle(perPartAtParts) }}
                  </span>
                </span>
                <span v-else-if="!data.minutes" class="review-card__aside">
                  and the routing becomes {{ formatCycle(perPartAtParts) }} a part
                </span>
              </span>
            </template>
          </v-radio>
        </div>

        <div
          :class="[
            'review-card__answer',
            'review-card__answer--prose',
            { 'review-card__answer--on': answer === 'wrong-job' },
          ]"
        >
          <v-radio color="primary" density="compact" value="wrong-job">
            <template #label>
              <span class="review-card__answer-prose">
                <b>The machine was running another job.</b>
                <span class="review-card__aside">
                  A task wasn't switched at the changeover, or the schedule wasn't updated, so
                  another job's cycles were counted here.
                </span>
                <router-link
                  v-for="job in data.jobs"
                  :key="job"
                  class="review-card__job"
                  :to="{ name: 'jobs', query: { jobNumber: String(job) } }"
                  @click.stop
                >
                  Check job #{{ job }}
                </router-link>
              </span>
            </template>
          </v-radio>
        </div>

        <div :class="['review-card__answer', { 'review-card__answer--on': answer === 'one-off' }]">
          <v-radio color="primary" density="compact" value="one-off">
            <template #label>
              <span class="review-card__answer-body">
                <b>Both are right.</b>
                <span class="review-card__aside">This run was just different; change nothing.</span>
              </span>
            </template>
          </v-radio>
        </div>
      </v-radio-group>

      <div class="review-card__submit">
        <v-btn
          color="primary"
          :disabled="!canSubmit"
          :loading="busy"
          :variant="dismissing ? 'tonal' : 'flat'"
          @click="submit"
        >
          {{ submitLabel }}
        </v-btn>
        <span class="review-card__aside">{{ submitNote }}</span>
      </div>
    </div>

    <HoverImagePreview
      :anchor="preview"
      :src="preview ? imageSrc : null"
      :subtitle="part?.description"
      :title="partName"
    />
  </v-card>
</template>

<script setup lang="ts">
import { DateTime } from 'luxon';
import { computed, ref, watch } from 'vue';
import HoverImagePreview from '@/components/HoverImagePreview.vue';
import MissingImage from '@/components/MissingImage.vue';
import api from '@/plugins/axios';
import { formatCycle, parseCycle } from '@/plugins/utils';
import { toastError, toastSuccess } from '@/plugins/vue-toast-notification';
import { usePartImagesStore } from '@/stores/part_images_store';

/** Matches the status app's CYCLE_TOLERANCE, which the report flags by. */
const TOLERANCE = 0.2;

type Answer = 'routing' | 'parts' | ReviewDismissReason;

const props = defineProps<{ item: CycleTimeReviewItem }>();
const emit = defineEmits<{ closed: [item: ReviewItem] }>();

const data = computed(() => props.item.data);
const part = computed(() => props.item.part ?? null);
const partName = computed(() => part.value?.part ?? data.value.part);

const partImages = usePartImagesStore();
const imageMissing = ref(false);
/** The part's image, or its assembly's when it has none of its own. */
const imageSrc = computed(() =>
  imageMissing.value ? '' : partImages.resolve(data.value.partId, part.value?.img),
);
const preview = ref<DOMRect | null>(null);

function showPreview(event: MouseEvent) {
  preview.value = (event.target as HTMLElement).getBoundingClientRect();
}

const opShort = computed(() => (data.value.op === null ? 'this op' : `op ${data.value.op}`));
const opLabel = computed(() =>
  [data.value.op === null ? '' : `op ${data.value.op}`, data.value.operation]
    .filter(Boolean)
    .join(' '),
);

function formatMoney(value: number): string {
  return value.toLocaleString(undefined, {
    maximumFractionDigits: 0,
    style: 'currency',
    currency: 'USD',
  });
}

const partLine = computed(() => {
  const value = part.value;
  if (!value) return '';
  return [
    value.description,
    value.customer,
    value.shopRate ? `${formatMoney(value.shopRate)}/h at the routing` : '',
  ]
    .filter(Boolean)
    .join(' · ');
});

const rangeLabel = computed(() => {
  const first = DateTime.fromISO(data.value.firstAt);
  const last = DateTime.fromISO(data.value.lastAt);
  return first.hasSame(last, 'day')
    ? first.toFormat('LLL d')
    : `${first.toFormat('LLL d')} – ${last.toFormat('LLL d')}`;
});

const whereLine = computed(() =>
  [
    data.value.machines.join(', '),
    data.value.jobs.map((job) => `job #${job}`).join(', '),
    `${data.value.counts} cycles, ${rangeLabel.value}`,
  ].join(' · '),
);

/** The routing's time a cycle now: its time a part, times the parts each cycle makes. */
const routingCycle = computed(() => (data.value.minutes ?? 0) * data.value.partsPerCount);
const routingLabel = computed(() =>
  data.value.partsPerCount > 1 ? `for ${data.value.partsPerCount} parts` : 'a part',
);

const ratio = computed(() =>
  routingCycle.value > 0 ? data.value.minutesPerCount / routingCycle.value : 0,
);
const verdict = computed(() =>
  data.value.fit === 'missing' || !ratio.value
    ? 'No time in the routing'
    : `Takes ${ratio.value.toFixed(1)}× the routing`,
);

/** The app's guess: a whole number of routing parts per cycle points at parts, otherwise the time. */
const likely = computed<Answer>(() =>
  data.value.suggestedPartsPerCount > 1 ? 'parts' : 'routing',
);

const answer = ref<Answer>('routing');
/** The routing's new time a part, as typed. */
const minutesInput = ref('');
const partsInput = ref<number | null>(2);
const alsoSetMinutes = ref(false);

watch(
  data,
  (value) => {
    answer.value = likely.value;
    minutesInput.value = formatCycle(value.minutesPerCount / Math.max(1, value.partsPerCount));
    partsInput.value = Math.max(value.suggestedPartsPerCount, value.partsPerCount + 1, 2);
  },
  { immediate: true },
);

const minutesValue = computed(() => parseCycle(minutesInput.value));
const partsValue = computed(() => Math.floor(Number(partsInput.value) || 0));
const perPartAtParts = computed(() => data.value.minutesPerCount / Math.max(1, partsValue.value));
const partsFit = computed(() => {
  const routing = data.value.minutes;
  return !!routing && Math.abs(perPartAtParts.value - routing) / routing <= TOLERANCE;
});

watch(partsFit, (fits) => (alsoSetMinutes.value = !fits), { immediate: true });

/** Whether the parts answer would also put a new time into the routing. */
const partsSetsMinutes = computed(() => !data.value.minutes || alsoSetMinutes.value);

/** The routing's time a cycle as the chosen answer would leave it, or null if it stays. */
const proposed = computed<{ cycle: number; parts: number; perPart: number } | null>(() => {
  if (answer.value === 'routing' && minutesValue.value > 0) {
    const parts = data.value.partsPerCount;
    return { cycle: minutesValue.value * parts, parts, perPart: minutesValue.value };
  }
  if (answer.value === 'parts' && partsValue.value >= 1) {
    const perPart = partsSetsMinutes.value ? perPartAtParts.value : (data.value.minutes ?? 0);
    return { cycle: perPart * partsValue.value, parts: partsValue.value, perPart };
  }
  return null;
});
const proposedCycle = computed(() => {
  const cycle = proposed.value?.cycle ?? 0;
  return Math.abs(cycle - routingCycle.value) > 1 / 600 ? cycle : 0;
});
const proposedLabel = computed(() => {
  if (!proposedCycle.value || !proposed.value) return '';
  const { cycle, parts, perPart } = proposed.value;
  return parts > 1 ? `${formatCycle(cycle)} for ${parts} parts` : `${formatCycle(perPart)} a part`;
});

const scaleMax = computed(() =>
  Math.max(data.value.minutesPerCount, routingCycle.value, proposedCycle.value, 1 / 60),
);

function share(minutes: number): string {
  return `${Math.min(100, (minutes / scaleMax.value) * 100)}%`;
}

const barsLabel = computed(() =>
  [
    `The machine takes ${formatCycle(data.value.minutesPerCount)} a cycle`,
    routingCycle.value
      ? `the routing has ${formatCycle(routingCycle.value)} ${routingLabel.value}`
      : 'the routing has no time',
  ].join('; '),
);

const dismissing = computed(() => answer.value === 'wrong-job' || answer.value === 'one-off');

const canSubmit = computed(() => {
  if (answer.value === 'routing') return minutesValue.value > 0;
  if (answer.value === 'parts') return partsValue.value >= 2;
  return true;
});

const submitLabel = computed(() => {
  if (answer.value === 'routing') return `Set routing to ${formatCycle(minutesValue.value)}`;
  if (answer.value === 'parts') {
    const parts = `Save ${partsValue.value} parts per cycle`;
    return partsSetsMinutes.value
      ? `${parts} and ${formatCycle(perPartAtParts.value)} a part`
      : parts;
  }
  return 'Dismiss';
});

/** The jobs the cycles came from, as "#150 and #155". */
const jobsText = computed(() => {
  const tasks = data.value.tasks ?? [];
  const jobs = [...new Set(tasks.length ? tasks.map((task) => task.job) : data.value.jobs)];
  const named = jobs.map((job) => `#${job}`);
  return named.length > 1 ? `${named.slice(0, -1).join(', ')} and ${named.at(-1)}` : named[0];
});
const jobsRan = computed(() => {
  const tasks = data.value.tasks ?? [];
  const many = new Set(tasks.length ? tasks.map((task) => task.job) : data.value.jobs).size > 1;
  return `${many ? 'Jobs' : 'Job'} ${jobsText.value} ran`;
});
/** The tasks a parts per cycle answer changes, as the note under the button names them. */
const tasksChanged = computed(() => {
  const tasks = data.value.tasks ?? [];
  const [task] = tasks;
  if (tasks.length === 1 && task) return `job #${task.job}'s task on ${task.machine}`;
  return `the tasks on job${tasks.length > 1 ? 's' : ''} ${jobsText.value}`;
});

const submitNote = computed(() => {
  if (dismissing.value) {
    return `Moves to Closed. It comes back only if the machine's time changes a lot.`;
  }
  const routing = `${opShort.value} in ${partName.value}'s routing`;
  if (answer.value !== 'parts') return `Changes ${routing}.`;
  return partsSetsMinutes.value
    ? `Changes ${tasksChanged.value} and ${routing}.`
    : `Changes ${tasksChanged.value}. The routing stays as it is.`;
});

const busy = ref(false);

async function send(request: () => Promise<ReviewItem>) {
  busy.value = true;
  try {
    emit('closed', await request());
  } catch (error) {
    const message = (error as { response?: { data?: { error?: string; message?: string } } })
      .response?.data;
    toastError(message?.error ?? message?.message ?? 'Could not save the review.');
  } finally {
    busy.value = false;
  }
}

function submit() {
  const id = props.item._id;
  const title = props.item.title;
  if (answer.value === 'routing') {
    const minutes = Math.round(minutesValue.value * 600) / 600;
    void send(async () => {
      const { data: item } = await api.post<ReviewItem>(`/reviews/${id}/apply`, { minutes });
      toastSuccess(`${title}: routing set to ${formatCycle(minutes)}`);
      return item;
    });
    return;
  }
  if (answer.value === 'parts') {
    const partsPerCount = partsValue.value;
    const minutes = partsSetsMinutes.value
      ? Math.round(perPartAtParts.value * 600) / 600
      : undefined;
    void send(async () => {
      const { data: item } = await api.post<ReviewItem>(`/reviews/${id}/apply`, {
        partsPerCount,
        ...(minutes ? { minutes } : {}),
      });
      toastSuccess(`${title}: ${partsPerCount} parts per cycle on ${jobsText.value}`);
      return item;
    });
    return;
  }
  const reason = answer.value;
  void send(async () => {
    const { data: item } = await api.post<ReviewItem>(`/reviews/${id}/dismiss`, { reason });
    return item;
  });
}
</script>

<style scoped>
.review-card {
  /* The thumbnail's width and the gap after it, so the answers line up under the title. */
  --review-indent: 128px;
  padding: 16px 18px;
}

@media (max-width: 700px) {
  .review-card {
    --review-indent: 0px;
    padding: 12px;
  }

  /* Ahead of the base rules below, so these carry the card class to win. */
  .review-card .review-card__top {
    gap: 12px;
  }

  .review-card .review-card__thumb {
    width: 64px;
    height: 48px;
  }
}

.review-card__top {
  display: flex;
  align-items: flex-start;
  gap: 16px;
}

.review-card__thumb-link {
  flex-shrink: 0;
  text-decoration: none;
}

.review-card__thumb {
  display: block;
  box-sizing: border-box;
  width: 112px;
  height: 72px;
  padding: 4px;
  border: 1px solid rgba(var(--v-theme-on-surface), 0.12);
  border-radius: 6px;
  object-fit: contain;
  cursor: zoom-in;
}

.review-card__thumb--missing {
  display: flex;
  font-size: 22px;
  cursor: pointer;
}

.review-card__summary {
  flex: 1;
  min-width: 0;
}

.review-card__head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 6px 12px;
}

/* Wide enough for the part name, or the verdict wraps under it. */
.review-card__title {
  flex: 1 1 220px;
  min-width: 0;
}

.review-card__name {
  font-size: 16px;
  font-weight: 600;
}

.review-card__name a {
  color: inherit;
}

.review-card__muted {
  font-weight: 400;
  opacity: 0.7;
}

.review-card__meta {
  margin-top: 2px;
  font-size: 13px;
  opacity: 0.72;
}

.review-card__verdict {
  flex-shrink: 0;
  font-weight: 600;
}

.review-card__bars {
  display: grid;
  grid-template-columns: 56px minmax(80px, 360px) minmax(0, 1fr);
  gap: 6px 10px;
  align-items: center;
  margin-top: 12px;
}

.review-card__bar-label {
  font-size: 12px;
  opacity: 0.7;
  text-align: right;
}

.review-card__scale {
  position: relative;
  height: 14px;
}

.review-card__bar {
  position: absolute;
  inset: 0 auto 0 0;
  display: flex;
  gap: 2px;
  border-radius: 3px;
}

.review-card__bar--machine {
  background: rgba(var(--v-theme-on-surface), 0.75);
}

/* Planned time, hatched, one segment a part. */
.review-card__segment {
  flex: 1;
  border-radius: 3px;
  background: repeating-linear-gradient(
    135deg,
    rgba(var(--v-theme-primary), 0.6) 0 4px,
    rgba(var(--v-theme-primary), 0.3) 4px 8px
  );
}

.review-card__ghost {
  position: absolute;
  inset: 0 auto 0 0;
  box-sizing: border-box;
  border: 1.5px dashed rgb(var(--v-theme-primary));
  border-radius: 3px;
}

.review-card__figure {
  font-size: 14px;
  font-variant-numeric: tabular-nums;
}

.review-card__figure b {
  font-size: 15px;
}

.review-card__proposed {
  font-weight: 600;
  color: rgb(var(--v-theme-primary));
}

.review-card__aside {
  font-size: 13px;
  opacity: 0.7;
}

@media (max-width: 700px) {
  .review-card__bars {
    grid-template-columns: 56px minmax(0, 1fr);
  }

  .review-card__figure {
    grid-column: 2;
    margin-bottom: 4px;
  }
}

.review-card__decide {
  margin: 14px 0 0 var(--review-indent);
}

.review-card__question {
  margin-bottom: 6px;
  font-size: 13px;
  font-weight: 600;
  opacity: 0.75;
}

.review-card__answers :deep(.v-selection-control-group) {
  gap: 6px;
}

.review-card__answer {
  padding: 2px 10px 2px 4px;
  border: 1px solid rgba(var(--v-theme-on-surface), 0.14);
  border-radius: 8px;
  background: rgb(var(--v-theme-surface));
}

.review-card__answer--on {
  border-color: rgb(var(--v-theme-primary));
  box-shadow: inset 0 0 0 1px rgb(var(--v-theme-primary));
  background: rgba(var(--v-theme-primary), 0.05);
}

.review-card__answer :deep(.v-label) {
  width: 100%;
  opacity: 1;
}

.review-card__answer-body {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
  padding: 4px 0;
  font-size: 14px;
  line-height: 1.35;
}

.review-card__answer-body b,
.review-card__answer-prose b {
  font-weight: 600;
}

/* An answer that is a sentence or two: the text flows, and the radio sits by its first line. */
.review-card__answer-prose {
  display: block;
  padding: 6px 0;
  font-size: 14px;
  line-height: 1.4;
}

.review-card__answer--prose :deep(.v-selection-control) {
  align-items: flex-start;
}

.review-card__input {
  flex: 0 0 84px;
}

/* A field and the words after it, kept together when the answer wraps. */
.review-card__pair {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  white-space: nowrap;
}

/* − and + either side, each a full-height button to tap. A set width rather than a flex basis:
   Firefox sizes the pair around it by its content otherwise, and the words after it overflow. */
.review-card__stepper {
  flex: none;
  width: 140px;
}

.review-card__likely {
  padding: 1px 8px;
  border-radius: 999px;
  background: rgba(var(--v-theme-primary), 0.12);
  color: rgb(var(--v-theme-primary));
  font-size: 11px;
  font-weight: 700;
}

.review-card__also {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 6px;
  font-size: 13px;
}

.review-card__also-box {
  width: 16px;
  height: 16px;
  accent-color: rgb(var(--v-theme-primary));
}

.review-card__job {
  margin-left: 4px;
  font-size: 13px;
  white-space: nowrap;
  color: rgb(var(--v-theme-primary));
}

.review-card__submit {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  margin-top: 12px;
}
</style>
