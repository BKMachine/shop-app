<template>
  <v-text-field
    v-bind="$attrs"
    class="shipment-date-field"
    :model-value="modelValue"
    type="date"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <span v-if="shortDate" aria-hidden="true" class="shipment-date-field__short">
      {{ shortDate }}
      <v-icon class="shipment-date-field__calendar" icon="mdi-calendar-blank-outline" size="18" />
    </span>
  </v-text-field>
</template>

<script setup lang="ts">
import { computed } from 'vue';

/**
 * A date field that shows a two-digit year (12/18/26) when it is too narrow for the browser's
 * own mm/dd/yyyy, so the calendar button isn't cut off. Focusing it shows the full date for typing.
 */
defineOptions({ inheritAttrs: false });

const props = defineProps<{ modelValue?: string | null }>();
const emit = defineEmits<{ 'update:modelValue': [value: string] }>();

const shortDate = computed(() => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(props.modelValue ?? '');
  return match ? `${match[2]}/${match[3]}/${match[1].slice(2)}` : '';
});
</script>

<style scoped>
.shipment-date-field {
  container-type: inline-size;
}

.shipment-date-field__short {
  display: none;
}

/* Firefox draws its calendar button in the text color, so the transparent text below hides it;
   draw one in its place. Chrome's button is an image and stays visible, so it needs none. */
.shipment-date-field__calendar {
  display: none;
  margin-inline-start: auto;
}

@supports (-moz-appearance: none) {
  .shipment-date-field__calendar {
    display: inline-flex;
  }
}

.shipment-date-field :deep(.v-field__input) {
  position: relative;
}

/* Too narrow for mm/dd/yyyy plus the calendar button: draw the short date over the input. */
@container (max-width: 164px) {
  .shipment-date-field__short {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    padding: inherit;
    pointer-events: none;
  }

  .shipment-date-field :deep(input) {
    color: transparent;
  }

  .shipment-date-field :deep(.v-field--focused input) {
    color: inherit;
  }

  .shipment-date-field :deep(.v-field--focused .shipment-date-field__short) {
    display: none;
  }
}
</style>
