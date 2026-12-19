<template>
  <v-btn
    v-for="(item, index) in items"
    :key="item._id"
    :class="['tile', 'elevation-2', { 'tile--colored': item.color, 'tile--white': white }]"
    :style="item.color ? { '--tile-color': item.color } : undefined"
    @click="$emit('edit', index)"
  >
    <v-img v-if="item.logo" class="logo" :src="item.logo" />
    <span v-else>{{ item.name }}</span>
    <!-- Optional corner marker, e.g. whether a printer shows in the Android app -->
    <span v-if="$slots.badge" class="tile-badge"><slot :item="item" name="badge" /></span>
    <v-tooltip activator="parent" location="top" offset="-20" open-delay="500">
      {{ item.name }}
    </v-tooltip>
  </v-btn>

  <v-btn class="tile elevation-2" color="blue-lighten-2" @click="$emit('create')">
    <v-icon icon="mdi-plus" size="36" />
  </v-btn>
</template>

<script setup lang="ts">
type TileItem = {
  _id: string;
  name: string;
  logo?: string | null;
  /** Border colour, e.g. a customer's schedule colour; the default border when empty. */
  color?: string | null;
};

defineProps<{
  items: TileItem[];
  /** Whole tile white in both themes, for logos made to sit on white (the customer grid). */
  white?: boolean;
}>();
defineEmits(['create', 'edit']);
</script>

<style scoped>
.tile {
  width: 120px;
  height: 120px;
  border: 1px solid #999999;
  margin: 8px;
  border-radius: 20px;
  position: relative;
}
.tile--colored {
  border: 3px solid var(--tile-color);
}
/* A white plate behind the logo, in both themes, so transparent logos with dark art or grey
   text stay visible on the dark tiles (same idea as .image-tile for product photos). */
.logo {
  width: 100px;
  height: 100px;
  padding: 6px;
  border-radius: 12px;
  background: #ffffff;
}
/* The tile itself is the white backing, so the logo needs no plate of its own. */
.tile--white {
  background: #ffffff;
  color: #1f2328;
}
.tile--white .logo {
  padding: 0;
  border-radius: 0;
}
.tile-badge {
  position: absolute;
  top: 8px;
  right: 10px;
  display: flex;
}
</style>
