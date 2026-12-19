import { watch } from 'vue';
import { createRouter, createWebHistory, type RouteMeta } from 'vue-router';
import { currentDeviceReady, deviceState } from '@/state/device';
import ActivityView from '@/views/ActivityView.vue';
import AuditTrailView from '@/views/AuditTrailView.vue';
import HomeView from '@/views/HomeView.vue';
import JobsView from '@/views/JobsView.vue';
import JobView from '@/views/jobs/JobView.vue';
import LocationsView from '@/views/LocationsView.vue';
import MachiningCalculatorView from '@/views/MachiningCalculatorView.vue';
import MaterialsView from '@/views/MaterialsView.vue';
import PhotoView from '@/views/PhotoView.vue';
import PartsView from '@/views/parts/PartsView.vue';
import PartView from '@/views/parts/PartView.vue';
import ReportsView from '@/views/ReportsView.vue';
import ReviewView from '@/views/ReviewView.vue';
import ScheduleView from '@/views/ScheduleView.vue';
import SettingsView from '@/views/SettingsView.vue';
import ShipmentArchiveView from '@/views/ShipmentArchiveView.vue';
import ShopMapView from '@/views/ShopMapView.vue';
import StatusView from '@/views/StatusView.vue';
import StatusSettingsView from '@/views/status/StatusSettingsView.vue';
import TestView from '@/views/TestView.vue';
import ToolReportView from '@/views/tools/ToolReportView.vue';
import ToolsView from '@/views/tools/ToolsView.vue';
import ToolView from '@/views/tools/ToolView.vue';

declare module 'vue-router' {
  interface RouteMeta {
    /** Full-screen page with no app bar or menu, e.g. a wall display. */
    bare?: boolean;
    /** Only for devices flagged as on the shop LAN; others are sent home. */
    lanOnly?: boolean;
    /**
     * Theme this page always uses, whatever the device has saved; `?theme=light|dark` overrides
     * it. Used by the wall display so a TV doesn't change with whoever last pressed the toggle.
     */
    lockedTheme?: 'light' | 'dark';
    /** Only for admin devices; others are sent home. */
    adminOnly?: boolean;
    /** Only for admin devices and those flagged to view reports; others are sent home. */
    reportsOnly?: boolean;
    /** Only for admin devices and those flagged to review; others are sent home. */
    reviewOnly?: boolean;
  }
}

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/',
      name: 'home',
      component: HomeView,
    },
    {
      path: '/tools',
      name: 'tools',
      component: ToolsView,
    },
    {
      path: '/tools/create',
      name: 'createTool',
      component: ToolView,
    },
    {
      path: '/tools/database/:id',
      name: 'viewTool',
      component: ToolView,
    },
    {
      path: '/jobs',
      name: 'jobs',
      component: JobsView,
    },
    {
      path: '/job/create',
      name: 'createJob',
      component: JobView,
    },
    {
      path: '/job/:id',
      name: 'viewJob',
      component: JobView,
    },
    {
      path: '/schedule',
      name: 'schedule',
      component: ScheduleView,
    },
    {
      // Read-only wall display for the shop TVs: /view/schedule?departments=Mills,Lathes&days=14
      path: '/view/schedule',
      name: 'scheduleDisplay',
      component: ScheduleView,
      props: { display: true },
      meta: { bare: true, lanOnly: true, lockedTheme: 'light' },
    },
    {
      path: '/locations',
      name: 'locations',
      component: LocationsView,
    },
    {
      path: '/settings',
      name: 'settings',
      component: SettingsView,
    },
    {
      path: '/report',
      name: 'toolReport',
      component: ToolReportView,
    },
    {
      path: '/parts',
      name: 'parts',
      component: PartsView,
    },
    {
      path: '/parts/create',
      name: 'createPart',
      component: PartView,
    },
    {
      path: '/parts/database/:id',
      name: 'viewPart',
      component: PartView,
    },
    {
      path: '/materials',
      name: 'materials',
      component: MaterialsView,
    },
    {
      // Phone page for taking a photo and uploading or printing it. Full screen so
      // it works as an iPhone home-screen app ("Add to Home Screen" from here).
      path: '/photo',
      name: 'photo',
      component: PhotoView,
      meta: { bare: true },
    },
    {
      path: '/shipments',
      name: 'shipments',
      component: ShipmentArchiveView,
    },
    {
      // Live machine status for the shop, so only on the shop network.
      path: '/status',
      name: 'status',
      component: StatusView,
      meta: { lanOnly: true },
    },
    {
      // Adds and changes the machines, which the server only lets admins do.
      path: '/status/settings',
      name: 'statusSettings',
      component: StatusSettingsView,
      meta: { adminOnly: true },
    },
    {
      // Floor plan with the presence sensors and where people are, so admins only.
      path: '/shop-map',
      name: 'shopMap',
      component: ShopMapView,
      meta: { adminOnly: true },
    },
    {
      // What each machine ran and what it was worth, so only for devices allowed reports.
      path: '/reports',
      name: 'reports',
      component: ReportsView,
      meta: { reportsOnly: true },
    },
    {
      // Approves changes the app suggests to routings and the like, so only for devices allowed
      // to review.
      path: '/review',
      name: 'review',
      component: ReviewView,
      meta: { reviewOnly: true },
    },
    {
      path: '/activity',
      name: 'activity',
      component: ActivityView,
    },
    {
      // Reads every change made in the app, which the server only gives admins.
      path: '/audit-trail',
      name: 'auditTrail',
      component: AuditTrailView,
      meta: { adminOnly: true },
    },
    {
      path: '/test',
      name: 'test',
      component: TestView,
    },
    {
      path: '/calculator',
      name: 'calculator',
      component: MachiningCalculatorView,
    },
  ],
});

/** Whether the device may open a route; null means it isn't loaded (or isn't allowed in). */
function deviceMayOpen(meta: RouteMeta, device: Device | null) {
  if (meta.lanOnly && !device?.isLan) return false;
  if (meta.adminOnly && !device?.isAdmin) return false;
  if (meta.reportsOnly && !device?.isAdmin && !device?.canViewReports) return false;
  if (meta.reviewOnly && !device?.isAdmin && !device?.canReview) return false;
  return true;
}

router.beforeEach(async (to) => {
  if (!to.meta.lanOnly && !to.meta.adminOnly && !to.meta.reportsOnly && !to.meta.reviewOnly) {
    return true;
  }
  await currentDeviceReady();
  return deviceMayOpen(to.meta, deviceState.current) || { name: 'home' };
});

// An admin can take a permission away while its page is open; leave the page when that happens.
watch(
  () => deviceState.current,
  (device) => {
    const route = router.currentRoute.value;
    if (deviceState.loaded && !deviceMayOpen(route.meta, device)) {
      void router.replace({ name: 'home' });
    }
  },
);

export default router;
