<template>
  <v-card class="status-legend" max-width="380">
    <v-card-title class="status-legend__title">What the colors mean</v-card-title>
    <v-card-text class="status-legend__body">
      <p class="status-legend__heading">Machine tile color</p>
      <ul class="status-legend__list">
        <li v-for="entry in TILE_COLORS" :key="entry.label">
          <span class="status-legend__swatch" :style="{ background: entry.color }">
            <v-icon v-if="entry.icon" color="white" :icon="entry.icon" size="14" />
          </span>
          {{ entry.label }}
        </li>
      </ul>

      <p class="status-legend__heading">On a tile</p>
      <ul class="status-legend__list">
        <li>
          <span class="status-legend__sample status-legend__sample--rapid">25%</span>
          Rapid override, when below 100% (FANUC machines)
        </li>
        <li>
          <span class="status-legend__sample status-legend__sample--jobs">2 jobs</span>
          Jobs on the machine; hover to list them
        </li>
        <li>
          <span class="status-legend__sample status-legend__sample--timer">00:12:34</span>
          Time since the tile last changed color
        </li>
        <li>
          <span class="status-legend__sample status-legend__sample--incomplete">
            <v-icon class="status-legend__no-cost" icon="mdi-currency-usd-off" size="13" />
            Job
          </span>
          Orange outline with a no-$ icon: the part needs more cost data
        </li>
        <li>
          <v-icon class="status-legend__mismatch" icon="mdi-calendar-alert" size="18" />
          Running a different job than the schedule has on it today
        </li>
      </ul>

      <p class="status-legend__heading">Department boxes (bottom right): spindle time</p>
      <p class="status-legend__note">
        Share of the last hour the department's machines spent in cycle.
      </p>
      <ul class="status-legend__list">
        <li v-for="band in spindleBands" :key="band.tone">
          <span :class="['status-legend__swatch', `status-legend__swatch--${band.tone}`]" />
          {{ band.label }}
        </li>
        <li>
          <span class="status-legend__sample status-legend__sample--trend">▲ ▼</span>
          Up or down since the reading 5 minutes earlier
        </li>
      </ul>
    </v-card-text>
  </v-card>
</template>

<script setup lang="ts">
import { SPINDLE_TONE_MIN_PERCENT } from '@/lib/spindle_tone';

// Colors match .machine.online.status-* and .machine:not(.online) in MachineTile.vue.
const TILE_COLORS = [
  { color: '#287428', label: 'Running a cycle' },
  { color: '#e89a23', label: 'In auto but stopped: waiting on the operator' },
  { color: '#bd0000', label: 'Alarm (flashes after 15 minutes)' },
  { color: '#6c6c6c', label: 'On, not in auto (setup or manual)' },
  { color: '#282828', icon: 'mdi-power-plug-off', label: 'Offline' },
  { color: '#282828', icon: 'mdi-timer-sand-complete', label: 'Idle for 4 hours or more' },
];

const { turbo, high, good, fair } = SPINDLE_TONE_MIN_PERCENT;
const spindleBands = [
  { tone: 'turbo', label: `${turbo}% or more` },
  { tone: 'high', label: `${high}% to ${turbo - 1}%` },
  { tone: 'good', label: `${good}% to ${high - 1}%` },
  { tone: 'fair', label: `${fair}% to ${good - 1}%` },
  { tone: 'low', label: `Under ${fair}%` },
];
</script>

<style scoped>
.status-legend__title {
  font-size: 1rem;
  padding-bottom: 0;
}

.status-legend__heading {
  margin: 10px 0 4px;
  font-size: 0.75rem;
  font-weight: 600;
  color: rgba(var(--v-theme-on-surface), 0.7);
}

.status-legend__note {
  margin: 0 0 6px;
  font-size: 0.8125rem;
  color: rgba(var(--v-theme-on-surface), 0.7);
}

.status-legend__list {
  display: grid;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: 0.875rem;
}

.status-legend__list li {
  display: flex;
  align-items: center;
  gap: 10px;
}

.status-legend__swatch {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 18px;
  border: 1px solid rgba(var(--v-theme-on-surface), 0.2);
  border-radius: 4px;
}

/* Match .department-performance__box--* in StatusView.vue. */
.status-legend__swatch--turbo {
  background: rgb(var(--v-theme-rateTurbo));
}

.status-legend__swatch--high {
  background: rgb(var(--v-theme-rateGood));
}

.status-legend__swatch--good {
  background: rgb(var(--v-theme-rateOk));
}

.status-legend__swatch--fair {
  background: rgb(var(--v-theme-rateWarn));
}

.status-legend__swatch--low {
  background: rgb(var(--v-theme-rateLow));
}

.status-legend__sample {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  min-width: 30px;
  height: 18px;
  padding: 0 5px;
  border-radius: 999px;
  font-size: 0.6875rem;
  font-weight: 700;
  color: #fff;
}

.status-legend__sample--rapid {
  background: #3a3a3a;
}

.status-legend__sample--jobs {
  background: #1565c0;
}

.status-legend__sample--timer {
  border-radius: 4px;
  background: #287428;
  font-variant-numeric: tabular-nums;
}

/* Match .job-row--incomplete in MachineTile.vue. */
.status-legend__sample--incomplete {
  gap: 2px;
  padding: 0 6px 0 4px;
  border: 2px solid #ffb84d;
  background: rgba(18, 18, 18, 0.85);
}

.status-legend__no-cost {
  color: #ffb84d;
}

.status-legend__sample--trend {
  min-width: 30px;
  color: rgb(var(--v-theme-on-surface));
}

.status-legend__mismatch {
  flex: none;
  width: 30px;
  color: rgb(var(--v-theme-warning));
}
</style>
