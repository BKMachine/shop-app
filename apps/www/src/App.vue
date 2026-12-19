<template>
  <v-app v-cloak>
    <v-app-bar v-if="!isBare" class="elevation-2">
      <v-app-bar-nav-icon @click.stop="toggleDrawer" />
      <v-app-bar-title>
        <v-avatar class="pointer" size="48" @click="router.push({ name: 'home' })">
          <!-- No fade-in: in a background tab the fade never runs and the logo stays blank. -->
          <v-img eager src="@/assets/img/bk_logo.png" :transition="false" />
        </v-avatar>
        BK Machine
      </v-app-bar-title>
      <div class="app-bar__actions">
        <v-chip
          v-if="awaitingApproval"
          class="app-bar__approval"
          color="warning"
          label
          prepend-icon="mdi-account-clock-outline"
          size="small"
          title="An admin approves new devices. Until then this one can look around but can't save anything. It changes by itself once approved."
          variant="tonal"
        >
          <span class="app-bar__approval-text">Waiting for approval</span>
        </v-chip>
        <DepartmentFilterMenu />
        <v-btn
          v-if="canReview"
          :aria-label="`Review (${reviewBadgeTitle})`"
          class="app-bar__review"
          density="comfortable"
          icon
          :title="`Review: ${reviewBadgeTitle}`"
          :to="{ name: 'review' }"
          variant="text"
        >
          <v-badge
            class="app-bar__review-badge"
            color="warning"
            :content="reviewBadgeCount"
            :model-value="reviewBadgeCount > 0"
            :offset-x="-4"
            :offset-y="-3"
          >
            <v-icon icon="mdi-clipboard-check-outline" />
          </v-badge>
        </v-btn>
        <v-btn
          aria-label="Assistant"
          density="comfortable"
          href="https://assistant.bkmachine.net"
          icon="mdi-robot-outline"
          rel="noopener noreferrer"
          target="_blank"
          title="Assistant"
          variant="text"
        />
        <v-icon
          :aria-label="scanReadyLabel"
          class="app-bar__scan-indicator"
          :color="scanReadyColor"
          icon="mdi-qrcode-scan"
          :title="scanReadyLabel"
        />
        <v-btn
          :aria-label="themeToggleLabel"
          density="comfortable"
          :icon="themeToggleIcon"
          :title="themeToggleLabel"
          variant="text"
          @click="toggleTheme"
        />
      </div>
    </v-app-bar>
    <v-navigation-drawer v-if="!isBare" v-model="drawer" :rail="drawerRail && !mobile">
      <v-list>
        <v-list-item link prepend-icon="mdi-apps" :to="{ name: 'home' }"> Home </v-list-item>
        <v-list-item link :prepend-icon="uiIcons.job" :to="{ name: 'jobs' }"> Jobs </v-list-item>
        <v-list-item link prepend-icon="mdi-calendar-clock" :to="{ name: 'schedule' }">
          Schedule
        </v-list-item>
        <v-list-item link :prepend-icon="uiIcons.part" :to="{ name: 'parts' }"> Parts </v-list-item>

        <v-list-item link :prepend-icon="uiIcons.tool" :to="{ name: 'tools' }"> Tools </v-list-item>
        <v-list-item link :prepend-icon="uiIcons.material" :to="{ name: 'materials' }">
          Materials
        </v-list-item>
        <v-list-item link prepend-icon="mdi-truck-check-outline" :to="{ name: 'shipments' }">
          Shipments
        </v-list-item>
        <v-list-item
          v-if="canViewReports"
          link
          prepend-icon="mdi-chart-box-outline"
          :to="{ name: 'reports' }"
        >
          Reports
        </v-list-item>
        <v-list-item v-if="isLan" link prepend-icon="mdi-pulse" :to="{ name: 'status' }">
          Status
        </v-list-item>
      </v-list>
      <template #append>
        <template v-if="showDev">
          <v-expand-transition>
            <div v-show="devOpen">
              <v-list-item link prepend-icon="mdi-test-tube" :to="{ name: 'test' }">
                WIP
              </v-list-item>
              <v-list-item
                v-if="isAdmin"
                link
                prepend-icon="mdi-floor-plan"
                :to="{ name: 'shopMap' }"
              >
                Shop Map
              </v-list-item>
              <v-list-item prepend-icon="mdi-barcode-scan" @click="scannerStore.scan('1650509908')">
                Test
              </v-list-item>
            </div>
          </v-expand-transition>
          <v-btn
            :aria-expanded="devOpen"
            aria-label="Toggle dev tools"
            block
            class="dev-toggle"
            height="24"
            rounded="0"
            variant="text"
            @click="devOpen = !devOpen"
          >
            <v-icon :icon="devOpen ? 'mdi-chevron-down' : 'mdi-chevron-up'" size="small" />
          </v-btn>
        </template>
        <v-list-item link prepend-icon="mdi-calculator" :to="{ name: 'calculator' }">
          Calculator
        </v-list-item>
        <v-list-item
          link
          prepend-icon="mdi-clipboard-text-clock-outline"
          :to="{ name: 'activity' }"
        >
          Activity
        </v-list-item>
        <v-list-item link prepend-icon="mdi-cart-outline" :to="{ name: 'toolReport' }">
          Tool Reorder
        </v-list-item>
        <v-divider />
        <v-list-item
          v-if="isAdmin"
          link
          prepend-icon="mdi-database-eye-outline"
          :to="{ name: 'auditTrail' }"
        >
          Audit Trail
        </v-list-item>
        <v-list-item link prepend-icon="mdi-cog" to="/settings"> Settings </v-list-item>
      </template>
    </v-navigation-drawer>
    <v-main> <RouterView /> </v-main>
    <v-dialog
      v-model="scannerStore.dialog"
      class="scan-dialog"
      max-width="560"
      scrim="rgba(9, 12, 20, 0.78)"
    >
      <ScanDialogTool v-if="scannerStore.type === 'tool'" />
      <ScanDialog404 v-else-if="scannerStore.type === '404'" />
    </v-dialog>
    <DisplayNameDialog />
  </v-app>
</template>

<script setup lang="ts">
import { computed, onBeforeMount, onBeforeUnmount, ref, watch } from 'vue';
import { useDisplay, useTheme } from 'vuetify';
import DepartmentFilterMenu from '@/components/DepartmentFilterMenu.vue';
import DisplayNameDialog from '@/components/DisplayNameDialog.vue';
import ScanDialog404 from '@/components/scanning/ScanDialog404.vue';
import ScanDialogTool from '@/components/scanning/ScanDialogTool.vue';
import onScan from '@/lib/onscan';
import { uiIcons } from '@/lib/uiIcons';
import router from '@/router';
import {
  isAppScanReady,
  startAppFocusTracking,
  useIdleHomeRedirectEnabled,
} from '@/state/app_focus';
import { canReview, canViewReports, currentDeviceReady, deviceState } from '@/state/device';
import {
  followReviewCount,
  openReviewCount,
  reviewBadgeCount,
  reviewWarningCount,
} from '@/state/reviews';
import { useJobScanDestination } from '@/state/scannerSettings';
import { useCustomerStore } from '@/stores/customer_store';
import { useMaterialsStore } from '@/stores/materials_store';
import { useScannerStore } from '@/stores/scanner_store';
import { useShipperStore } from '@/stores/shipper_store';
import { useSupplierStore } from '@/stores/supplier_store';
import { useToolCategoryStore } from '@/stores/tool_category_store';
import { useVendorStore } from '@/stores/vendor_store';

const customerStore = useCustomerStore();
const materialsStore = useMaterialsStore();
const scannerStore = useScannerStore();
const shipperStore = useShipperStore();
const supplierStore = useSupplierStore();
const toolCategoryStore = useToolCategoryStore();
const vendorStore = useVendorStore();
const theme = useTheme();

const THEME_STORAGE_KEY = 'shop-app-theme';
const DRAWER_RAIL_STORAGE_KEY = 'shop-app-drawer-rail';
const IDLE_HOME_REDIRECT_TIMEOUT_MS = 1000 * 60 * 5;
const IDLE_ACTIVITY_EVENTS: Array<keyof WindowEventMap> = [
  'pointerdown',
  'pointermove',
  'keydown',
  'touchstart',
  'wheel',
  'scroll',
];

// onscan.js by default ignores chars other than alphanumeric
// mappedCodes are chars we do want included in scans
const mappedCodes: { [key: string]: string } = {
  ' ': ' ',
  ':': ':',
  '-': '-',
  '|': '|',
};

// Hardware barcode scanner
onScan.attachTo(document, {
  minLength: 5,
  suffixKeyCodes: [13],
  ignoreIfFocusOn: ['input', 'textarea', 'select'],
  keyCodeMapper: (e: KeyboardEvent) => {
    return mappedCodes[e.key] || onScan.decodeKeyEvent(e);
  },
});

document.addEventListener('scan', (e) => {
  // Handle Location scans from a QRCode starting with Loc:
  if (e.detail.scanCode.startsWith('Loc:')) {
    const [location, position] = e.detail.scanCode.replace('Loc:', '').split(' | ');
    router.push({ name: 'locations', query: { loc: location, pos: position } });
    return;
  }

  // Handle production job scans from a QRCode starting with bk-job:
  if (e.detail.scanCode.startsWith('bk-job:')) {
    const jobNumber = e.detail.scanCode.replace('bk-job:', '');
    const jobScanDestination = useJobScanDestination.value;
    router.push({
      name: 'viewJob',
      params: { id: jobNumber },
      query: jobScanDestination === 'general' ? {} : { tab: jobScanDestination },
    });
    return;
  }

  // Handle Tool scans from tool sleeve barcodes
  scannerStore.scan(e.detail.scanCode);
});

function readStoredDrawerRail(): boolean {
  if (typeof window === 'undefined') return false;
  return window.localStorage.getItem(DRAWER_RAIL_STORAGE_KEY) === 'true';
}

const { mobile } = useDisplay();
const drawer = ref(true);
const drawerRail = ref(readStoredDrawerRail());
const devOpen = ref(false);

// Below Vuetify's mobile breakpoint the drawer is a hidden overlay, so the menu button opens and
// closes it; on wider screens it collapses the drawer to icons (rail) instead.
function toggleDrawer() {
  if (mobile.value) {
    drawer.value = !drawer.value;
    return;
  }

  drawer.value = true;
  drawerRail.value = !drawerRail.value;
}
let idleHomeRedirectTimeoutId: ReturnType<typeof setTimeout> | null = null;

const isDarkTheme = computed(() => theme.global.name.value === 'dark');

/** What the review badge counts, in words. */
const reviewBadgeTitle = computed(() => {
  const waiting = `${openReviewCount.value} waiting`;
  const warnings = reviewWarningCount.value;
  return warnings ? `${waiting}, ${warnings} warning${warnings === 1 ? '' : 's'}` : waiting;
});

const themeToggleIcon = computed(() => {
  return isDarkTheme.value ? 'mdi-weather-sunny' : 'mdi-weather-night';
});

const themeToggleLabel = computed(() => {
  return isDarkTheme.value ? 'Switch to light mode' : 'Switch to dark mode';
});

const scanReadyColor = computed(() => {
  return isAppScanReady.value ? 'success' : 'grey';
});

const scanReadyLabel = computed(() => {
  return isAppScanReady.value ? 'Ready to scan' : 'Not ready to scan: click in the app first';
});

function toggleTheme() {
  theme.change(isDarkTheme.value ? 'light' : 'dark');
}

function clearIdleHomeRedirectTimeout() {
  if (!idleHomeRedirectTimeoutId) return;
  clearTimeout(idleHomeRedirectTimeoutId);
  idleHomeRedirectTimeoutId = null;
}

function scheduleIdleHomeRedirect() {
  if (!useIdleHomeRedirectEnabled.value) {
    clearIdleHomeRedirectTimeout();
    return;
  }

  clearIdleHomeRedirectTimeout();

  idleHomeRedirectTimeoutId = setTimeout(() => {
    idleHomeRedirectTimeoutId = null;
    if (!useIdleHomeRedirectEnabled.value) return;
    if (router.currentRoute.value.name === 'home') return;
    // Wall displays stay on their page.
    if (router.currentRoute.value.meta.bare) return;
    void router.push({ name: 'home' });
  }, IDLE_HOME_REDIRECT_TIMEOUT_MS);
}

function resetIdleHomeRedirectTimeout() {
  scheduleIdleHomeRedirect();
}

function startIdleHomeRedirectTracking() {
  if (typeof window === 'undefined') return;

  for (const eventName of IDLE_ACTIVITY_EVENTS) {
    window.addEventListener(eventName, resetIdleHomeRedirectTimeout, { passive: true });
  }
}

function stopIdleHomeRedirectTracking() {
  if (typeof window === 'undefined') return;

  for (const eventName of IDLE_ACTIVITY_EVENTS) {
    window.removeEventListener(eventName, resetIdleHomeRedirectTimeout);
  }
}

onBeforeMount(() => {
  startAppFocusTracking();
  startIdleHomeRedirectTracking();
  void customerStore.fetch();
  void materialsStore.fetch();
  void shipperStore.fetch();
  void supplierStore.fetch();
  void toolCategoryStore.fetch();
  void vendorStore.fetch();
  void currentDeviceReady();

  if (!lockedTheme.value) applyStoredTheme();
});

onBeforeUnmount(() => {
  stopIdleHomeRedirectTracking();
  clearIdleHomeRedirectTimeout();
});

function applyStoredTheme() {
  const storedTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
  if (storedTheme === 'light' || storedTheme === 'dark') {
    theme.change(storedTheme);
  }
}

/** The theme the current page is locked to (route meta, or `?theme=`), or null to follow the device. */
const lockedTheme = computed<'light' | 'dark' | null>(() => {
  const route = router.currentRoute.value;
  if (!route.meta.lockedTheme) return null;
  const requested = route.query.theme;
  return requested === 'light' || requested === 'dark' ? requested : route.meta.lockedTheme;
});

watch(lockedTheme, (value, previous) => {
  if (value) theme.change(value);
  else if (previous) applyStoredTheme();
});

watch(
  () => theme.global.name.value,
  (value) => {
    // A locked page's theme isn't the device's choice, so it isn't saved.
    if (lockedTheme.value) return;
    window.localStorage.setItem(THEME_STORAGE_KEY, value);
  },
  { immediate: true },
);

watch(
  drawerRail,
  (value) => {
    window.localStorage.setItem(DRAWER_RAIL_STORAGE_KEY, String(value));
  },
  { immediate: true },
);

watch(
  () => useIdleHomeRedirectEnabled.value,
  (enabled) => {
    if (!enabled) {
      clearIdleHomeRedirectTimeout();
      return;
    }

    scheduleIdleHomeRedirect();
  },
  { immediate: true },
);

const showDev = computed<boolean>(() => {
  return location.host.includes('localhost') || location.host.includes('127.0.0.1');
});

const isLan = computed<boolean>(() => Boolean(deviceState.current?.isLan));

const isAdmin = computed<boolean>(() => Boolean(deviceState.current?.isAdmin));
/** Registered but not approved yet: it can read, not change anything. */
const awaitingApproval = computed(() => deviceState.current?.approved === false);

// Only admins and devices flagged to review can see or act on the review queue.
watch(canReview, (reviewer) => reviewer && followReviewCount(), { immediate: true });

/** Pages such as wall displays that show without the app bar and menu. */
const isBare = computed<boolean>(() => Boolean(router.currentRoute.value.meta.bare));
</script>

<style scoped>
/* One 36px slot per icon (comfortable icon buttons) and a 4px gap, so a button and a plain
   indicator sit evenly, 40px apart. */
.app-bar__actions {
  display: flex;
  align-items: center;
  gap: 4px;
}

/* On a phone the chip keeps only its clock icon; its title still says why. */
@media (max-width: 599px) {
  .app-bar__approval-text {
    display: none;
  }
}

.app-bar__scan-indicator {
  width: 36px;
  transition: color 120ms ease;
}

/* The round button would clip the badge that sits over its edge. */
.app-bar__review {
  overflow: visible;
}

/* A small count on the icon's corner (placed by the badge's offsets), clear of the next icon. */
.app-bar__review-badge :deep(.v-badge__badge) {
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  font-size: 10px;
}

.dev-toggle {
  opacity: 0.5;
}

.dev-toggle:hover {
  opacity: 1;
}

.scan-dialog {
  backdrop-filter: blur(4px);
}
</style>
