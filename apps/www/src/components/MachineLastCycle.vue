<template>
  <div>
    Last Cycle:
    <template v-if="latest > 0">
      <v-tooltip v-if="history.length > 1 || derivedCycle" location="bottom" open-delay="150">
        <template #activator="{ props: tooltipProps }">
          <span
            v-bind="tooltipProps"
            :class="[
              'last-cycle-value',
              'last-cycle-value--hover',
              { 'last-cycle-value--derived': showsDerived },
            ]"
          >
            <span v-if="showsDerived" class="derived-mark" title="Part worked out from its runs"
              >Σ</span
            >
            {{ formatCycleDuration(shown) }}
          </span>
        </template>
        <div class="cycle-history-tooltip">
          <div
            v-for="(cycle, index) in history"
            :key="index"
            :class="[
              'cycle-history-tooltip__row',
              index === 0 && !showsDerived ? 'cycle-history-tooltip__row--latest' : '',
            ]"
          >
            <span class="cycle-history-tooltip__index">{{ index + 1 }}.</span>
            <span>{{ formatCycleDuration(cycle) }}</span>
          </div>
          <template v-if="derivedCycle">
            <div class="derived-tooltip">
              <div
                :class="[
                  'cycle-history-tooltip__row',
                  showsDerived ? 'cycle-history-tooltip__row--latest' : '',
                ]"
              >
                <span>Σ Part:</span>
                <span>{{ formatCycleDuration(derivedCycle.ms) }}</span>
              </div>
              <div v-if="derivedCycle.runs.length > 1" class="derived-tooltip__runs">
                {{ derivedCycle.runs.map(formatCycleDuration).join(' + ') }}
              </div>
              <div
                :class="['derived-tooltip__confidence', `confidence--${derivedCycle.confidence}`]"
              >
                Confidence: {{ confidenceLabel }}
              </div>
              <div v-if="derivedCycle.reason" class="derived-tooltip__reason">
                {{ reasonText[derivedCycle.reason] }}
              </div>
            </div>
          </template>
        </div>
      </v-tooltip>
      <span v-else class="last-cycle-value">{{ formatCycleDuration(latest) }}</span>
    </template>
    <template v-else>---</template>
    <span v-if="macroTimer !== undefined"> ({{ macroTimer }})</span>
  </div>
</template>

<script setup lang="ts">
import { Duration } from 'luxon';
import { computed } from 'vue';

const props = defineProps<{
  lastCycle: MachineLastCycle;
  /** Shown in parentheses after the cycle time when defined. */
  macroTimer?: string;
  /** The latest part worked out from the runs, for machines that report no part count. */
  derivedCycle?: DerivedCycle;
}>();

const CONFIDENCE_LABELS: Record<PartConfidence, string> = {
  high: 'High',
  medium: 'Medium',
  low: 'Low (setup)',
};

const reasonText: Record<PartSetupReason, string> = {
  learning: 'Still learning this machine’s runs',
  'no-repeat': 'Doesn’t match the recent parts',
  'no-main': 'No main run; relearning the job',
};

const confidenceLabel = computed(() =>
  props.derivedCycle ? CONFIDENCE_LABELS[props.derivedCycle.confidence] : '',
);

/**
 * The part is shown in place of the last run when it was put together from several runs and is
 * likely production. A part of one run is the run itself.
 */
const showsDerived = computed(() => {
  const part = props.derivedCycle;
  return !!part && part.runs.length > 1 && part.confidence !== 'low';
});

const history = computed(() => {
  const { lastCycle } = props;
  if (Array.isArray(lastCycle)) return lastCycle.filter((cycle) => cycle > 0);
  return lastCycle > 0 ? [lastCycle] : [];
});

const latest = computed(() => history.value[0] ?? 0);

const shown = computed(() =>
  showsDerived.value && props.derivedCycle ? props.derivedCycle.ms : latest.value,
);

function formatCycleDuration(milliseconds: number) {
  const seconds = Math.floor(milliseconds / 1000);
  const dur = Duration.fromObject({ seconds });
  if (dur.as('hours') > 1) return dur.toFormat('h:mm:ss');
  return dur.toFormat('m:ss');
}
</script>

<style scoped>
.last-cycle-value {
  display: inline-block;
}

.last-cycle-value--hover {
  cursor: help;
  text-decoration: underline;
  text-decoration-style: dotted;
  text-underline-offset: 2px;
}

.cycle-history-tooltip {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.cycle-history-tooltip__row {
  display: flex;
  align-items: baseline;
  gap: 6px;
  white-space: nowrap;
}

.cycle-history-tooltip__row--latest {
  text-decoration: underline;
  text-underline-offset: 2px;
}

.cycle-history-tooltip__index {
  min-width: 1.25rem;
  opacity: 0.7;
}

/* A part put together from several runs, rather than one measured cycle. */
.last-cycle-value--derived {
  text-decoration-style: dashed;
  text-decoration-color: #7fd1ff;
}

.derived-mark {
  margin-right: 2px;
  color: #7fd1ff;
  font-weight: 600;
}

.derived-tooltip {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-top: 6px;
  padding-top: 6px;
  border-top: 1px solid rgba(255, 255, 255, 0.3);
  white-space: nowrap;
}

.derived-tooltip__runs,
.derived-tooltip__reason {
  opacity: 0.8;
}

.confidence--high {
  color: #8be28b;
}

.confidence--medium {
  color: #ffd27f;
}

.confidence--low {
  color: #ff9a9a;
}
</style>
