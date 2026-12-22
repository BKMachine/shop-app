<template>
  <v-card class="tool-reorder" rounded="lg">
    <div class="tool-reorder__top">
      <div>
        <div class="text-title-large">Reorder</div>
        <p class="tool-reorder__intro">
          Tools at or below their minimum with Auto Reorder on, plus manual orders. The reorder
          email lists the ones not yet ordered, every Monday at 8 AM.
        </p>
        <div class="tool-reorder__totals">
          Total <b>{{ formatCost(total) }}</b>
          <span class="tool-reorder__dot">·</span>
          Not yet ordered <b>{{ formatCost(unOrderedTotal) }}</b>
          <template v-if="overdueCount">
            <span class="tool-reorder__dot">·</span>
            <span class="tool-reorder__overdue-total" :title="OVERDUE_HINT">
              <v-icon icon="mdi-alert" size="small" />
              {{ overdueCount }} ordered over {{ OVERDUE_DAYS / 7 }} weeks ago
            </span>
          </template>
        </div>
      </div>
      <div class="tool-reorder__email">
        <v-btn
          color="primary"
          :disabled="!unOrderedCount"
          prepend-icon="mdi-email-outline"
          variant="flat"
          @click="mailConfirmVisible = true"
        >
          Email reorder list
        </v-btn>
        <div v-if="tools.length && !unOrderedCount" class="tool-reorder__email-note">
          Nothing to send: all ordered
        </div>
      </div>
    </div>

    <p v-if="loaded && !tools.length" class="tool-reorder__empty">Nothing needs ordering.</p>

    <section v-for="[ vendor, vendorTools ] in items" :key="vendor" class="tool-reorder__group">
      <h2 class="tool-reorder__vendor">{{ vendor }}</h2>
      <table class="tool-reorder__table">
        <colgroup>
          <col class="col-ordered" />
          <col class="col-ordered-on" />
          <col class="col-item" />
          <col />
          <col class="col-supplier" />
          <col class="col-stock" />
          <col class="col-qty" />
          <col class="col-each" />
          <col class="col-cost" />
          <col class="col-links" />
        </colgroup>
        <thead>
          <tr>
            <th class="center" :title="ORDERED_HINT">Ordered</th>
            <th>Ordered on</th>
            <th>Item</th>
            <th>Description</th>
            <th>Supplier</th>
            <th class="num">Stock / Min</th>
            <th class="num">Qty</th>
            <th class="num">Each</th>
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
            <td class="center tool-reorder__ordered">
              <v-checkbox-btn
                :aria-label="`Ordered: ${tool.item}`"
                class="tool-reorder__check"
                density="compact"
                :model-value="tool.onOrder"
                :title="ORDERED_HINT"
                @update:model-value="toggleOnOrder(tool)"
              />
            </td>
            <td class="tool-reorder__ordered-on">
              <template v-if="tool.onOrder && tool.orderedOn">
                <span :title="orderedOnTitle(tool)">
                  <span class="tool-reorder__stacked">Ordered</span>
                  {{ formatOrderedOn(tool.orderedOn) }}
                </span>
                <v-chip
                  v-if="isOverdue(tool)"
                  class="tool-reorder__overdue"
                  color="warning"
                  label
                  prepend-icon="mdi-alert"
                  size="x-small"
                  :title="OVERDUE_HINT"
                  variant="flat"
                >
                  {{ daysSinceOrdered(tool) }}d
                </v-chip>
              </template>
            </td>
            <td class="tool-reorder__item">
              {{ tool.item }}
              <span v-if="supplierName(tool)" class="tool-reorder__stacked">
                · {{ supplierName(tool) }}
              </span>
            </td>
            <td class="tool-reorder__description" :title="tool.description">
              {{ tool.description }}
            </td>
            <td class="tool-reorder__wide">{{ supplierName(tool) }}</td>
            <td class="num tool-reorder__stock">
              <span class="tool-reorder__stacked">Stock</span>
              {{ tool.stock }} / {{ tool.reorderThreshold }}
            </td>
            <td class="num tool-reorder__wide">
              {{ getOrderQty(tool) }}
              <span v-if="isManualOrderQty(tool)" class="tool-reorder__manual">manual</span>
            </td>
            <td class="num tool-reorder__wide">{{ formatCost(tool.cost || 0) }}</td>
            <td class="num tool-reorder__cost">
              {{ getCost(tool) }}
              <span class="tool-reorder__stacked">
                {{ getOrderQty(tool) }} × {{ formatCost(tool.cost || 0) }}
                <span v-if="isManualOrderQty(tool)" class="tool-reorder__manual">manual</span>
              </span>
            </td>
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
  </v-card>
</template>

<script setup lang="ts">
import { getOrderQty, isManualOrderQty } from '@repo/utilities/tools';
import { DateTime } from 'luxon';
import { computed, onMounted, ref } from 'vue';
import ConfirmDialog from '@/components/ConfirmDialog.vue';
import api from '@/plugins/axios';
import { toastError, toastSuccess } from '@/plugins/vue-toast-notification';
import router from '@/router';
import { useToolStore } from '@/stores/tool_store';

const ORDERED_HINT = 'Marks the tool On Order. Saves right away.';

/** An order still open after this long has likely arrived without being scanned in, or is lost. */
const OVERDUE_DAYS = 14;
const OVERDUE_HINT =
  `Ordered over ${OVERDUE_DAYS / 7} weeks ago and still on order: it may have arrived without ` +
  'being scanned in, or not been delivered.';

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
const overdueCount = computed(() => tools.value.filter(isOverdue).length);

/** Whole days since it was marked ordered; null when it isn't on order or has no date. */
function daysSinceOrdered(tool: Tool): number | null {
  if (!tool.onOrder || !tool.orderedOn) return null;
  const ordered = DateTime.fromISO(tool.orderedOn);
  if (!ordered.isValid) return null;
  return Math.floor(DateTime.now().diff(ordered, 'days').days);
}

function isOverdue(tool: Tool) {
  const days = daysSinceOrdered(tool);
  return days !== null && days > OVERDUE_DAYS;
}

function formatOrderedOn(value: string) {
  const date = DateTime.fromISO(value);
  if (!date.isValid) return '';
  return date.hasSame(DateTime.now(), 'year')
    ? date.toFormat('LLL d')
    : date.toFormat('LLL d, yyyy');
}

function orderedOnTitle(tool: Tool) {
  const days = daysSinceOrdered(tool);
  const date = tool.orderedOn ? DateTime.fromISO(tool.orderedOn).toLocaleString() : '';
  if (days === null) return date;
  return `${date}: ${days === 0 ? 'today' : `${days} ${days === 1 ? 'day' : 'days'} ago`}`;
}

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
  // The server stamps the same date as it saves; this list doesn't get the saved tool back.
  if (tool.onOrder) tool.orderedOn = new Date().toISOString();
  toolStore.update(tool);
}

function open(tool: Tool) {
  router.push({ name: 'viewTool', params: { id: tool._id }, query: { tab: 'stock' } });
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
.tool-reorder {
  padding: 16px;
  container-type: inline-size;
}

.tool-reorder__top {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 8px;
}

.tool-reorder__intro,
.tool-reorder__empty {
  margin: 2px 0 12px;
  color: rgba(var(--v-theme-on-surface), 0.65);
  font-size: 0.875rem;
}

.tool-reorder__email {
  display: flex;
  flex: none;
  flex-direction: column;
  gap: 4px;
}

.tool-reorder__email-note {
  color: rgba(var(--v-theme-on-surface), 0.65);
  font-size: 0.8125rem;
  text-align: center;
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
  margin: 18px 0 4px;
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

.col-ordered-on {
  width: 124px;
}

.tool-reorder__ordered-on {
  white-space: nowrap;
}

.tool-reorder__overdue {
  margin-left: 6px;
}

/* Stands out from the grey totals line, as the chips do in the rows. */
.tool-reorder__overdue-total {
  color: rgb(var(--v-theme-warning));
  font-weight: 600;
}

.col-supplier {
  width: 120px;
}

.col-stock,
.col-each,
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

/* Only in the stacked rows below, where the supplier, qty and each columns are folded in. */
.tool-reorder__stacked {
  display: none;
}

/* A small laptop: tighter columns, so the description keeps a readable width. */
@container (max-width: 1080px) {
  .col-ordered,
  .col-qty,
  .col-links {
    width: 68px;
  }

  .col-item {
    width: 96px;
  }

  .col-ordered-on {
    width: 112px;
  }

  .col-supplier {
    width: 96px;
  }

  .col-stock,
  .col-each,
  .col-cost {
    width: 80px;
  }
}

/* A phone or tablet: each tool is a stacked row, as ten columns don't fit. */
@container (max-width: 900px) {
  .tool-reorder__table,
  .tool-reorder__table tbody {
    display: block;
  }

  .tool-reorder__table thead,
  .tool-reorder__wide {
    display: none;
  }

  .tool-reorder__table tr {
    display: grid;
    grid-template-areas:
      "check description description cost"
      "check item item cost"
      "check stock ordered links";
    grid-template-columns: 40px auto 1fr auto;
    column-gap: 8px;
    align-items: center;
    padding: 8px 0 4px;
    border-bottom: 1px solid rgba(var(--v-theme-on-surface), 0.12);
  }

  .tool-reorder__table td {
    padding: 0;
    border: 0;
  }

  .tool-reorder__ordered {
    grid-area: check;
    align-self: start;
  }

  .tool-reorder__check {
    width: 40px;
    height: 40px;
  }

  .tool-reorder__description {
    grid-area: description;
    align-self: start;
    font-size: 0.9375rem;
    font-weight: 600;
    overflow-wrap: anywhere;
    white-space: normal;
  }

  .tool-reorder__item {
    grid-area: item;
  }

  .tool-reorder__cost {
    grid-area: cost;
    align-self: start;
    font-size: 0.9375rem;
    font-weight: 600;
  }

  .tool-reorder__stacked {
    display: inline;
    color: rgba(var(--v-theme-on-surface), 0.65);
  }

  .tool-reorder__row--ordered .tool-reorder__stacked {
    color: inherit;
  }

  .tool-reorder__cost .tool-reorder__stacked {
    display: block;
    font-size: 0.8125rem;
    font-weight: 400;
  }

  .tool-reorder__stock {
    grid-area: stock;
    font-size: 0.8125rem;
    white-space: nowrap;
  }

  /* The date stays whole; an overdue chip may drop below it. */
  .tool-reorder__ordered-on {
    grid-area: ordered;
    font-size: 0.8125rem;
    white-space: normal;
  }

  .tool-reorder__ordered-on > span {
    white-space: nowrap;
  }

  .tool-reorder__links {
    grid-area: links;
    justify-self: end;
  }

  /* Big enough for a thumb. */
  .tool-reorder__links > .v-btn,
  .tool-reorder__link-slot {
    width: 40px;
    height: 40px;
  }
}

@container (max-width: 600px) {
  .tool-reorder__top {
    flex-direction: column;
    align-items: stretch;
  }
}
</style>
