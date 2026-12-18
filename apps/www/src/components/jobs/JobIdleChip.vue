<template>
  <!-- An in-process job that hasn't been on a machine for a while: likely done or paused,
  with a status nobody updated. -->
  <v-chip v-if="idle" color="on-surface" prepend-icon="mdi-sleep" :title="title" variant="tonal">
    Idle {{ idle.days }}d
  </v-chip>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { type JobActivityInput, jobIdleInfo } from '@/lib/job_activity';

const props = defineProps<{ job: JobActivityInput }>();

const idle = computed(() => jobIdleInfo(props.job));

const title = computed(() => {
  if (!idle.value) return undefined;
  const since = idle.value.lastActivity.toLocaleDateString('en-US');
  return `In process, but nothing has run on a machine since ${since} (${idle.value.days} days). Mark it machining complete, close it, or start it on a machine.`;
});
</script>
