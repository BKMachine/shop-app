<template>
  <v-dialog
    max-width="480"
    :model-value="modelValue"
    :persistent="busy"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <v-card rounded="lg">
      <v-card-title>Calibrate {{ deviceName }}</v-card-title>
      <v-card-text>
        <p class="text-body-medium mb-4">
          Phones and tags send at different strengths, so each one needs measuring once. Hold it
          still at the distance below from a node, then press Measure.
        </p>
        <v-select
          v-model="node"
          class="mb-2"
          :disabled="busy"
          hide-details
          item-title="name"
          item-value="id"
          :items="nodes"
          label="Node"
          variant="outlined"
        />
        <div class="text-body-small text-medium-emphasis mt-3 mb-1">Distance from the node</div>
        <v-btn-toggle
          v-model="distanceFt"
          color="primary"
          density="comfortable"
          :disabled="busy"
          divided
          mandatory
          variant="outlined"
        >
          <v-btn v-for="option in DISTANCES" :key="option.ft" :value="option.ft">
            {{ option.title }}
          </v-btn>
        </v-btn-toggle>
        <div class="text-body-small text-medium-emphasis mt-1 mb-4">
          3 ft is the most accurate. Very close up, the signal swings with how it is held.
        </div>

        <div class="text-body-medium mb-3">Right now: <strong>{{ liveLine }}</strong></div>

        <template v-if="phase === 'measuring'">
          <v-progress-linear
            class="mb-1"
            color="primary"
            height="6"
            :model-value="progress"
            rounded
          />
          <div class="text-body-small mb-2">Listening… {{ samples.length }} readings so far</div>
        </template>
        <v-alert v-if="problem" density="compact" type="warning" variant="tonal">
          {{ problem }}
        </v-alert>
        <v-alert
          v-if="phase === 'measured' && result"
          density="compact"
          type="info"
          variant="tonal"
        >
          Heard at {{ result.rssi }} dBm over {{ result.count }} readings. rssi@1m
          {{ reading?.rssiAt1m ?? '?' }}
          → <strong>{{ result.value }}</strong>, so it reads
          {{ length(distanceFt) }}
          there. Save to use it on every node.
        </v-alert>
        <v-alert v-if="phase === 'saved'" density="compact" type="success" variant="tonal">
          Saved. The nodes use it within a few seconds: watch "Right now".
        </v-alert>
      </v-card-text>
      <v-card-actions>
        <v-btn
          :disabled="busy || !deviceId"
          title="Back to the node's default rssi@1m"
          @click="clear"
        >
          Clear
        </v-btn>
        <v-spacer />
        <v-btn :disabled="busy" @click="emit('update:modelValue', false)">
          {{ phase === 'saved' ? 'Done' : 'Cancel' }}
        </v-btn>
        <v-btn
          v-if="phase === 'measured'"
          color="primary"
          :loading="saving"
          variant="flat"
          @click="save"
        >
          Save
        </v-btn>
        <v-btn
          v-else
          color="primary"
          :disabled="!node || busy"
          :loading="phase === 'measuring'"
          variant="flat"
          @click="measure"
        >
          {{ phase === 'saved' ? 'Measure again' : 'Measure' }}
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { calibrationFor, DEFAULT_ABSORPTION, FT_PER_M } from '@/lib/useShopPresence';

/**
 * Long enough for 6 or so readings: a node reports a device that is held still only every 5 s
 * (ESPresense skips reports until it moves). Its rssi is already smoothed, so a few is enough.
 */
const MEASURE_MS = 30_000;
const MIN_READINGS = 4;
const DISTANCES = [
  { title: '6 in', ft: 0.5 },
  { title: '1 ft', ft: 1 },
  { title: '3 ft', ft: 3 },
];

const props = defineProps<{
  modelValue: boolean;
  /** A named device (ESPresense id, e.g. phone:dave). */
  deviceId: string | null;
  deviceName: string;
  nodes: PresenceNode[];
  /** Live devices, to listen to. */
  devices: PresenceDevice[];
  /** The node to start with: their office, or the nearest one. */
  defaultNode: string | null;
  saveAction: (deviceId: string, rssiAt1m: number | null) => Promise<void>;
}>();

const emit = defineEmits<{ 'update:modelValue': [boolean] }>();

type Phase = 'setup' | 'measuring' | 'measured' | 'saved';
const phase = ref<Phase>('setup');
const node = ref<string | null>(null);
const distanceFt = ref(3);
const samples = ref<number[]>([]);
const progress = ref(0);
const problem = ref<string | null>(null);
const result = ref<{ rssi: number; count: number; value: number } | null>(null);
const saving = ref(false);
let timer: ReturnType<typeof setInterval> | undefined;
let lastAt = '';

const busy = computed(() => phase.value === 'measuring' || saving.value);

watch(
  () => props.modelValue,
  (open) => {
    stopTimer();
    if (!open) return;
    phase.value = 'setup';
    node.value = props.defaultNode ?? props.nodes[0]?.id ?? null;
    distanceFt.value = 3;
    problem.value = null;
    result.value = null;
  },
  { immediate: true },
);

// A new node or distance needs a new measurement.
watch([node, distanceFt], () => {
  if (phase.value === 'measured') phase.value = 'setup';
});

const nodeName = computed(() => props.nodes.find((n) => n.id === node.value)?.name ?? 'the node');

/** What the chosen node hears from the device right now. */
const reading = computed(() =>
  props.devices
    .find((device) => device.id === props.deviceId)
    ?.readings.find((r) => r.node === node.value),
);

const liveLine = computed(() => {
  const r = reading.value;
  if (!r) return `${nodeName.value} doesn't hear it`;
  return `${length(r.distance * FT_PER_M)} from ${nodeName.value} (${Math.round(r.rssi)} dBm)`;
});

// Each new reading while measuring is one sample.
watch(reading, (r) => {
  if (phase.value !== 'measuring' || !r || r.at === lastAt) return;
  lastAt = r.at;
  samples.value.push(r.rssi);
});

function measure() {
  samples.value = [];
  problem.value = null;
  result.value = null;
  // Only readings that arrive from now on count.
  lastAt = reading.value?.at ?? '';
  const started = Date.now();
  phase.value = 'measuring';
  progress.value = 0;
  timer = setInterval(() => {
    progress.value = Math.min(100, ((Date.now() - started) / MEASURE_MS) * 100);
    if (progress.value >= 100) {
      stopTimer();
      finish();
    }
  }, 200);
}

function finish() {
  const heard = [...samples.value].sort((a, b) => a - b);
  if (heard.length < MIN_READINGS) {
    problem.value = `Heard it only ${heard.length} times. Is it close to ${nodeName.value}?`;
    phase.value = 'setup';
    return;
  }
  const middle = Math.floor(heard.length / 2);
  const median =
    heard.length % 2 ? (heard[middle] ?? 0) : ((heard[middle - 1] ?? 0) + (heard[middle] ?? 0)) / 2;
  const absorption = props.nodes.find((n) => n.id === node.value)?.absorption ?? DEFAULT_ABSORPTION;
  const value = calibrationFor(median, distanceFt.value / FT_PER_M, absorption);
  if (value < -110 || value > -20) {
    problem.value = `That works out at ${value} dBm, which can't be right. Try again.`;
    phase.value = 'setup';
    return;
  }
  result.value = { rssi: Math.round(median * 10) / 10, count: heard.length, value };
  phase.value = 'measured';
}

async function store(value: number | null) {
  if (!props.deviceId) return;
  saving.value = true;
  try {
    await props.saveAction(props.deviceId, value);
    phase.value = 'saved';
  } catch {
    // Stays open; the page says what went wrong.
  } finally {
    saving.value = false;
  }
}

const save = () => result.value && store(result.value.value);
const clear = () => store(null);

function stopTimer() {
  clearInterval(timer);
  timer = undefined;
  if (phase.value === 'measuring') phase.value = 'setup';
}

function length(ft: number) {
  return ft < 1 ? `${Math.round(ft * 12)} in` : `${ft.toFixed(1)} ft`;
}

onBeforeUnmount(stopTimer);
</script>
