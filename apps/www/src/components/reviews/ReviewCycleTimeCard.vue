<template>
  <v-card class="review-card" rounded="lg" variant="outlined">
    <div class="review-card__head">
      <router-link
        class="review-card__thumb-link"
        :title="`Open ${part?.part ?? data.part}`"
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
      <div class="review-card__title">
        <div>
          <router-link :to="{ name: 'viewPart', params: { id: data.partId } }">
            {{ part?.part ?? data.part }}
          </router-link>
          <span v-if="part?.revision" class="review-card__muted"> Rev {{ part.revision }}</span>
          <span class="review-card__op"> · {{ opLabel }}</span>
        </div>
        <div v-if="part" class="review-card__part text-body-medium text-medium-emphasis">
          {{ [part.description, part.customer].filter(Boolean).join(' · ') }}
          <span v-if="part.price" class="review-card__money">
            · {{ formatMoney(part.price) }} each · {{ formatMoney(part.shopRate) }}/h
          </span>
        </div>
        <div v-else class="review-card__part text-body-medium text-warning">The part is gone</div>
        <div class="review-card__where text-body-small text-medium-emphasis">
          <v-icon icon="mdi-timer-cog-outline" size="14" />
          {{ data.machines.join(', ') }} · {{ jobsLabel }} · {{ rangeLabel }}
        </div>
      </div>
      <v-chip :color="data.fit === 'missing' ? 'info' : 'warning'" size="small" variant="tonal">
        {{ data.fit === 'missing' ? 'No cycle time' : 'Doesn’t fit the routing' }}
      </v-chip>
    </div>

    <div class="review-card__figures">
      <div>
        <div class="review-card__label">Machine, a count</div>
        <div class="review-card__value">{{ formatCycle(data.minutesPerCount) }}</div>
        <div class="review-card__note">
          middle half {{ formatCycle(data.low) }}–{{ formatCycle(data.high) }} over
          {{ data.counts }} counts
        </div>
      </div>
      <div>
        <div class="review-card__label">Routing, a part</div>
        <div class="review-card__value">
          {{ data.minutes === null ? 'None' : formatCycle(data.minutes) }}
        </div>
        <div class="review-card__note">
          {{
            data.partsPerCount > 1
              ? `each count is ${data.partsPerCount} parts, so ${formatCycle((data.minutes ?? 0) * data.partsPerCount)} a count`
              : 'one part a count'
          }}
        </div>
      </div>
      <div v-if="data.minutes">
        <div class="review-card__label">Machine ÷ routing</div>
        <div class="review-card__value">×{{ ratio.toFixed(2) }}</div>
        <div class="review-card__note">{{ ratioNote }}</div>
      </div>
    </div>

    <div class="review-card__actions">
      <div class="review-card__action">
        <div class="review-card__action-text">Each count is one part, so the routing is</div>
        <v-text-field
          v-model="minutesInput"
          class="review-card__input"
          density="compact"
          hide-details
          placeholder="m:ss"
          variant="outlined"
        />
        <v-btn
          color="primary"
          :disabled="!(minutesValue > 0)"
          :loading="busy === 'minutes'"
          variant="flat"
          @click="applyMinutes"
        >
          Set routing
        </v-btn>
      </div>

      <div v-if="data.minutes" class="review-card__action">
        <div class="review-card__action-text">Each count is</div>
        <v-text-field
          v-model.number="partsInput"
          class="review-card__input review-card__input--parts"
          density="compact"
          hide-details
          min="1"
          type="number"
          variant="outlined"
        />
        <div class="review-card__action-text">
          parts: {{ formatCycle(perPartAtParts) }} a part,
          <span :class="partsFit ? 'text-success' : 'text-warning'">
            {{ partsFit ? 'fits' : 'still off' }}
            the routing
          </span>
        </div>
        <v-checkbox
          v-model="alsoSetMinutes"
          class="review-card__check"
          density="compact"
          hide-details
          :label="`and set the routing to ${formatCycle(perPartAtParts)}`"
        />
        <v-btn
          color="primary"
          :disabled="!(partsValue >= 1)"
          :loading="busy === 'parts'"
          variant="flat"
          @click="applyParts"
        >
          Apply
        </v-btn>
      </div>

      <v-btn
        class="review-card__dismiss"
        :loading="busy === 'dismiss'"
        variant="text"
        @click="dismiss"
      >
        Dismiss
      </v-btn>
    </div>

    <HoverImagePreview
      :anchor="preview"
      :src="preview ? imageSrc : null"
      :subtitle="part?.description"
      :title="part?.part ?? data.part"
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

const props = defineProps<{ item: CycleTimeReviewItem }>();
const emit = defineEmits<{ closed: [item: ReviewItem] }>();

const data = computed(() => props.item.data);
const part = computed(() => props.item.part ?? null);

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

const opLabel = computed(() =>
  [data.value.op === null ? '' : `op ${data.value.op}`, data.value.operation]
    .filter(Boolean)
    .join(' '),
);

function formatMoney(value: number): string {
  return value.toLocaleString(undefined, { style: 'currency', currency: 'USD' });
}
const busy = ref<'minutes' | 'parts' | 'dismiss' | null>(null);

/** The machine time a count, over the parts each count stands for now: the time a part. */
const minutesInput = ref('');
const partsInput = ref(1);
const alsoSetMinutes = ref(false);

watch(
  data,
  (value) => {
    minutesInput.value = formatCycle(value.minutesPerCount / Math.max(1, value.partsPerCount));
    partsInput.value = Math.max(value.suggestedPartsPerCount, value.partsPerCount, 1);
    if (partsInput.value === value.partsPerCount && value.suggestedPartsPerCount <= 1) {
      partsInput.value = Math.max(2, value.partsPerCount + 1);
    }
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

const ratio = computed(() => {
  const perCount = (data.value.minutes ?? 0) * data.value.partsPerCount;
  return perCount > 0 ? data.value.minutesPerCount / perCount : 0;
});
const ratioNote = computed(() =>
  data.value.suggestedPartsPerCount > 1
    ? `about ${data.value.suggestedPartsPerCount} routing parts a count`
    : ratio.value > 1
      ? 'slower than the routing'
      : 'faster than the routing',
);

const jobsLabel = computed(() => data.value.jobs.map((job) => `#${job}`).join(', '));
const rangeLabel = computed(() => {
  const first = DateTime.fromISO(data.value.firstAt);
  const last = DateTime.fromISO(data.value.lastAt);
  return first.hasSame(last, 'day')
    ? first.toFormat('LLL d')
    : `${first.toFormat('LLL d')} – ${last.toFormat('LLL d')}`;
});

async function send(kind: 'minutes' | 'parts' | 'dismiss', request: () => Promise<ReviewItem>) {
  busy.value = kind;
  try {
    const closed = await request();
    emit('closed', closed);
  } catch (error) {
    const message = (error as { response?: { data?: { error?: string; message?: string } } })
      .response?.data;
    toastError(message?.error ?? message?.message ?? 'Could not save the review.');
  } finally {
    busy.value = null;
  }
}

function applyMinutes() {
  const minutes = Math.round(minutesValue.value * 600) / 600;
  void send('minutes', async () => {
    const { data: item } = await api.post<ReviewItem>(`/reviews/${props.item._id}/apply`, {
      minutes,
    });
    toastSuccess(`${props.item.title}: routing set to ${formatCycle(minutes)}`);
    return item;
  });
}

function applyParts() {
  const partsPerCount = partsValue.value;
  const minutes = alsoSetMinutes.value ? Math.round(perPartAtParts.value * 600) / 600 : undefined;
  void send('parts', async () => {
    const { data: item } = await api.post<ReviewItem>(`/reviews/${props.item._id}/apply`, {
      partsPerCount,
      ...(minutes ? { minutes } : {}),
    });
    toastSuccess(`${props.item.title}: each count is ${partsPerCount} parts`);
    return item;
  });
}

function dismiss() {
  void send('dismiss', async () => {
    const { data: item } = await api.post<ReviewItem>(`/reviews/${props.item._id}/dismiss`);
    return item;
  });
}
</script>

<style scoped>
.review-card {
  /* The thumbnail's width and the gap after it, so the figures line up with the title. */
  --review-indent: 140px;
  padding: 16px;
}

@media (max-width: 700px) {
  .review-card {
    --review-indent: 0px;
  }
}

.review-card__head {
  display: flex;
  align-items: flex-start;
  gap: 12px;
}

.review-card__thumb-link {
  flex-shrink: 0;
  text-decoration: none;
}

.review-card__thumb {
  display: block;
  box-sizing: border-box;
  width: 128px;
  height: 80px;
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

.review-card__muted,
.review-card__op {
  font-weight: 400;
  opacity: 0.75;
}

.review-card__part {
  font-weight: 400;
}

.review-card__money {
  white-space: nowrap;
}

.review-card__title {
  flex: 1;
  min-width: 0;
  font-weight: 600;
}

.review-card__title a {
  color: inherit;
}

.review-card__where {
  font-weight: 400;
}

.review-card__figures {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 16px;
  margin: 16px 0 16px var(--review-indent);
}

.review-card__label {
  font-size: 12px;
  opacity: 0.7;
}

.review-card__value {
  font-size: 22px;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
}

.review-card__note {
  font-size: 12px;
  opacity: 0.7;
}

.review-card__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px 24px;
  margin-left: var(--review-indent);
}

.review-card__dismiss {
  margin-left: auto;
}

.review-card__action {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.review-card__action-text {
  font-size: 14px;
}

.review-card__input {
  flex: 0 0 96px;
}

.review-card__input--parts {
  flex-basis: 72px;
}

.review-card__check {
  flex: 0 0 auto;
}
</style>
