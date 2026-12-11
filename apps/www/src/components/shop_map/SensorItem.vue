<template>
  <v-list-item :active="active" color="primary" @click="emit('select')">
    <template #prepend>
      <v-icon :color="online ? 'success' : 'grey'" :icon="icon" />
    </template>
    <v-list-item-title>{{ title }}</v-list-item-title>
    <v-list-item-subtitle>{{ subtitle }}</v-list-item-subtitle>
    <template v-if="editing" #append>
      <v-btn
        v-if="placed"
        icon="mdi-map-marker-remove-outline"
        size="small"
        title="Take off the map"
        variant="text"
        @click.stop="emit('unplace')"
      />
      <v-btn
        :icon="placed ? 'mdi-map-marker-radius-outline' : 'mdi-map-marker-plus-outline'"
        size="small"
        :title="placed ? 'Put somewhere else' : 'Put on the map'"
        variant="text"
        @click.stop="emit('place')"
      />
    </template>
    <template v-else-if="!placed" #append>
      <v-chip size="x-small" variant="tonal">Not on map</v-chip>
    </template>
  </v-list-item>
</template>

<script setup lang="ts">
defineProps<{
  title: string;
  subtitle: string;
  icon: string;
  online: boolean;
  placed: boolean;
  active: boolean;
  editing: boolean;
}>();

const emit = defineEmits<{ select: []; place: []; unplace: [] }>();
</script>
