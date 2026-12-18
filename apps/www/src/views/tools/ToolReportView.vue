<template>
  <v-container class="tool-reorder">
    <div class="tool-reorder__top">
      <div>
        <h1 class="tool-reorder__title">Tool Reorder</h1>
        <p class="tool-reorder__intro">
          Tools at or below their minimum with Auto Reorder on, plus manual orders. The reorder
          email lists the ones not yet ordered, every Monday at 8 AM.
        </p>
        <div class="tool-reorder__totals">
          Total <b>{{ formatCost(total) }}</b>
          <span class="tool-reorder__dot">·</span>
          Not yet ordered <b>{{ formatCost(unOrderedTotal) }}</b>
        </div>
      </div>
      <v-btn
        color="primary"
        :disabled="!unOrderedCount"
        prepend-icon="mdi-email-outline"
        variant="flat"
        @click="mailConfirmVisible = true"
      >
        Email reorder list
      </v-btn>
    </div>

    <p v-if="loaded && !tools.length" class="tool-reorder__empty">Nothing needs ordering.</p>

    <section v-for="[ vendor, vendorTools ] in items" :key="vendor" class="tool-reorder__group">
      <h2 class="tool-reorder__vendor">{{ vendor }}</h2>
      <table class="tool-reorder__table">
        <colgroup>
          <col class="col-ordered" />
          <col class="col-item" />
          <col />
          <col class="col-supplier" />
          <col class="col-stock" />
          <col class="col-qty" />
          <col class="col-cost" />
          <col class="col-links" />
        </colgroup>
        <thead>
          <tr>
            <th class="center" :title="ORDERED_HINT">Ordered</th>
            <th>Item</th>
            <th>Description</th>
            <th>Supplier</th>
            <th class="num">Stock / Min</th>
            <th class="num">Qty</th>
            <th class="num">Cost</th>
            <th class="center">Links</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="tool in vendorTools"
            :key="tool._id"
            :class="{ 'tool-reorder__row--ordered': tool.onOrder }"
          >
            <td class="center">
              <v-checkbox-btn
                :aria-label="`Ordered: ${tool.item}`"
                class="tool-reorder__check"
                density="compact"
                :model-value="tool.onOrder"
                :title="ORDERED_HINT"
                @update:model-value="toggleOnOrder(tool)"
              />
            </td>
            <td>{{ tool.item }}</td>
            <td class="tool-reorder__description" :title="tool.description">
              {{ tool.description }}
            </td>
            <td>{{ supplierName(tool) }}</td>
            <td class="num">{{ tool.stock }} / {{ tool.reorderThreshold }}</td>
            <td class="num">
              {{ getOrderQty(tool) }}
              <span v-if="isManualOrderQty(tool)" class="tool-reorder__manual">manual</span>
            </td>
            <td class="num">{{ getCost(tool) }}</td>
            <td class="center tool-reorder__links">
              <v-btn
                aria-label="Open the tool"
                density="comfortable"
                icon="mdi-open-in-app"
                size="small"
                title="Open the tool"
                variant="text"
                @click="open(tool)"
              />
              <v-btn
                v-if="tool.orderLink"
                aria-label="Open the order page"
                density="comfortable"
                icon="mdi-cart-outline"
                size="small"
                title="Open the order page"
                variant="text"
                @click="openOrder(tool)"
              />
              <!-- Holds the cart's place so the open icons stay in one column. -->
              <span v-else class="tool-reorder__link-slot" />
            </td>
          </tr>
        </tbody>
      </table>
    </section>

    <ConfirmDialog
      v-model="mailConfirmVisible"
      confirm-text="Send"
      :loading="mailSending"
      :message="mailConfirmMessage"
      title="Send the reorder email?"
      @confirm="mail"
    />
  </v-container>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import ConfirmDialog from '@/components/ConfirmDialog.vue';
import api from '@/plugins/axios';
import { toastError, toastSuccess } from '@/plugins/vue-toast-notification';
import router from '@/router';
import { useToolStore } from '@/stores/tool_store';

const ORDERED_HINT = 'Marks the tool On Order. Saves right away.';

const toolStore = useToolStore();

const USDollar = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
});

const tools = ref<Tool[]>([]);
const loaded = ref(false);
const mailConfirmVisible = ref(false);
const mailSending = ref(false);

function formatCost(cost: number): string {
  return USDollar.format(cost);
}

// Reorder qty only counts when the auto reorder has actually triggered
function getAutoOrderQty(tool: Tool): number {
  const triggered = tool.autoReorder && tool.stock <= tool.reorderThreshold;
  return triggered ? tool.reorderQty || 0 : 0;
}

// Order the larger of the triggered auto reorder qty and the manual order qty
function getOrderQty(tool: Tool): number {
  return Math.max(getAutoOrderQty(tool), tool.manualOrderQty || 0);
}

function isManualOrderQty(tool: Tool): boolean {
  return (tool.manualOrderQty || 0) > getAutoOrderQty(tool);
}

function getCost(tool: Tool): string {
  return formatCost((tool.cost || 0) * getOrderQty(tool));
}

function vendorName(tool: Tool): string {
  return tool.vendor && typeof tool.vendor === 'object' ? tool.vendor.name : 'No Brand';
}

function supplierName(tool: Tool): string {
  return tool.supplier && typeof tool.supplier === 'object' ? tool.supplier.name : '';
}

type Item = [vendor: string, matches: Tool[]];
const items = computed<Item[]>(() => {
  const groups = new Map<string, Tool[]>();
  for (const tool of tools.value) {
    const key = vendorName(tool);
    const group = groups.get(key.toLowerCase());
    if (group) group.push(tool);
    else groups.set(key.toLowerCase(), [tool]);
  }
  return [...groups.values()]
    .map((group): Item => {
      const sorted = [...group].sort((a, b) =>
        (a.item ?? '').toLowerCase().localeCompare((b.item ?? '').toLowerCase()),
      );
      return [vendorName(group[0] as Tool), sorted];
    })
    .sort((a, b) => a[0].toLowerCase().localeCompare(b[0].toLowerCase()));
});

function sumCost(list: Tool[]) {
  return list.reduce((sum, tool) => sum + getOrderQty(tool) * (tool.cost || 0), 0);
}

const unOrderedTools = computed(() => tools.value.filter((tool) => !tool.onOrder));
const total = computed(() => sumCost(tools.value));
const unOrderedTotal = computed(() => sumCost(unOrderedTools.value));
const unOrderedCount = computed(() => unOrderedTools.value.length);

const mailConfirmMessage = computed(() => {
  const count = unOrderedCount.value;
  return `It lists the ${count} ${count === 1 ? 'tool' : 'tools'} not yet ordered (${formatCost(unOrderedTotal.value)}).`;
});

onMounted(() => {
  tools.value = [];
  api
    .get<Tool[]>('/tools/reorders')
    .then(({ data }) => {
      tools.value = data;
    })
    .finally(() => {
      loaded.value = true;
    });
});

function toggleOnOrder(tool: Tool) {
  tool.onOrder = !tool.onOrder;
  toolStore.update(tool);
}

function open(tool: Tool) {
  router.push({ name: 'viewTool', params: { id: tool._id } });
}

function openOrder(tool: Tool) {
  if (tool.orderLink) {
    window.open(tool.orderLink, '_blank');
  }
}

async function mail() {
  mailSending.value = true;
  try {
    await api.get('/mail/reorders');
    toastSuccess('Reorder email sent');
    mailConfirmVisible.value = false;
  } catch {
    toastError('The reorder email could not be sent');
  } finally {
    mailSending.value = false;
  }
}
</script>

<style scoped>
.tool-reorder__top {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 8px;
}

.tool-reorder__title {
  margin: 8px 0 2px;
  font-size: 1.5rem;
  font-weight: 600;
}

.tool-reorder__intro,
.tool-reorder__empty {
  margin: 0 0 12px;
  color: rgba(var(--v-theme-on-surface), 0.65);
  font-size: 0.875rem;
}

.tool-reorder__totals {
  font-size: 0.9375rem;
  font-variant-numeric: tabular-nums;
}

.tool-reorder__dot {
  margin: 0 4px;
  color: rgba(var(--v-theme-on-surface), 0.5);
}

.tool-reorder__vendor {
  margin: 22px 0 4px;
  font-size: 1rem;
  font-weight: 700;
}

.tool-reorder__table {
  width: 100%;
  border-collapse: collapse;
  table-layout: fixed;
  font-size: 0.875rem;
}

.col-ordered,
.col-qty,
.col-links {
  width: 76px;
}

.col-item {
  width: 110px;
}

.col-supplier {
  width: 120px;
}

.col-stock,
.col-cost {
  width: 96px;
}

.tool-reorder__table th {
  padding: 6px 8px;
  border-bottom: 1px solid rgba(var(--v-theme-on-surface), 0.15);
  color: rgba(var(--v-theme-on-surface), 0.65);
  font-size: 0.75rem;
  font-weight: 600;
  text-align: left;
}

.tool-reorder__table td {
  padding: 2px 8px;
  border-bottom: 1px solid rgba(var(--v-theme-on-surface), 0.08);
  font-variant-numeric: tabular-nums;
}

.tool-reorder__table .num {
  text-align: right;
}

.tool-reorder__table .center {
  text-align: center;
}

.tool-reorder__check {
  justify-content: center;
}

.tool-reorder__description {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tool-reorder__row--ordered td:not(:first-child) {
  color: rgba(var(--v-theme-on-surface), 0.5);
}

.tool-reorder__manual {
  margin-left: 4px;
  font-size: 0.75rem;
  font-style: italic;
  opacity: 0.7;
}

.tool-reorder__links {
  white-space: nowrap;
}

.tool-reorder__links > * {
  vertical-align: middle;
}

.tool-reorder__link-slot {
  display: inline-block;
  width: 28px;
}
</style>
