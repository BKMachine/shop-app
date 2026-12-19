<template>
  <div class="color-setting py-2">
    <ColorWheel v-model="color" :size="148" />
    <div class="color-setting__content">
      <div class="text-title-small">{{ title }}</div>
      <div class="text-body-medium text-medium-emphasis">{{ description }}</div>
      <div class="d-flex align-center ga-3 pt-3">
        <div
          class="color-setting__swatch"
          :style="{ background: color || defaultColor }"
          title="Light mode"
        />
        <div
          v-if="darkPreview"
          class="color-setting__swatch color-setting__swatch--dark"
          :style="{ background: themedColor(color || defaultColor || '#cccccc', true) }"
          title="Dark mode: dark colours are lightened to stay visible"
        />
        <v-text-field
          v-model="hexInput"
          class="color-setting__hex"
          density="compact"
          hide-details="auto"
          label="Hex"
          persistent-placeholder
          :placeholder="(defaultColor ?? '#cccccc').replace(/^#/, '').toUpperCase()"
          prefix="#"
          :rules="[hexRule]"
          spellcheck="false"
          variant="outlined"
          @blur="syncHexInput"
        />
        <v-btn
          v-if="clearable && color"
          prepend-icon="mdi-backup-restore"
          size="small"
          variant="text"
          @click="color = ''"
        >
          Use Default
        </v-btn>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import ColorWheel from '@/components/ColorWheel.vue';
import { themedColor } from '@/lib/colors';

/**
 * A colour wheel with a swatch and a hex field, for a record's colour setting. The model is
 * `#rrggbb`, or '' for none (then `defaultColor` is what shows).
 */
defineProps<{
  title: string;
  description: string;
  /** The colour shown when none is set. */
  defaultColor?: string;
  /** Offer a Use Default button that clears the colour. */
  clearable?: boolean;
  /** Also show the colour as the dark theme shows it (see themedColor). */
  darkPreview?: boolean;
}>();

const color = defineModel<string>({ default: '' });

/** `#rrggbb` from a typed hex (with or without `#`, 3 or 6 digits), '' for empty, or null. */
function parseHex(value: string | null | undefined): string | null {
  const trimmed = (value ?? '').trim().replace(/^#/, '');
  if (!trimmed) return '';
  if (/^[0-9a-f]{3}$/i.test(trimmed)) {
    return `#${[...trimmed].map((digit) => digit + digit).join('')}`.toLowerCase();
  }
  if (/^[0-9a-f]{6}$/i.test(trimmed)) return `#${trimmed}`.toLowerCase();
  return null;
}

function hexRule(value: string) {
  return parseHex(value) !== null || 'Invalid hex colour';
}

/** The hex as typed, without its `#`; the colour only changes once it reads as a valid hex. */
const hexInput = ref('');

/** On leaving the field, show the colour in use: tidies `e53` to `EE5533`, drops invalid text. */
function syncHexInput() {
  hexInput.value = color.value.replace(/^#/, '').toUpperCase();
}

watch(hexInput, (value) => {
  const parsed = parseHex(value);
  if (parsed !== null && parsed !== color.value) color.value = parsed;
});

// Follow the wheel and the dialog opening, but leave the field alone while it is being typed in.
watch(
  color,
  (value) => {
    if (parseHex(hexInput.value) !== value) hexInput.value = value.replace(/^#/, '').toUpperCase();
  },
  { immediate: true },
);
</script>

<style scoped>
.color-setting {
  display: flex;
  align-items: center;
  gap: 1rem;
  flex-wrap: wrap;
}

.color-setting__content {
  flex: 1 1 220px;
}

.color-setting__hex {
  flex: 0 0 150px;
}

.color-setting__swatch {
  flex: 0 0 auto;
  width: 32px;
  height: 32px;
  border: 1px solid rgb(0 0 0 / 25%);
  border-radius: 8px;
}

/* Framed in the dark theme's surface, as it would sit on a dark page. */
.color-setting__swatch--dark {
  border: 4px solid #1a232b;
}
</style>
