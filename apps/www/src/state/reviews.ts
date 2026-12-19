import { computed, ref, watch } from 'vue';
import api from '@/plugins/axios';
import { socket } from '@/plugins/socket';
import { hasDepartmentFilter, shownDepartments } from '@/state/departmentFilter';

/** Reviews waiting for a reviewer. */
export const openReviewCount = ref(0);
/** Running tasks whose cycle time looks wrong, from the last check. */
export const reviewWarningCount = ref(0);
/** Everything on the Review page, answers needed and warnings both, for the header's badge. */
export const reviewBadgeCount = computed(() => openReviewCount.value + reviewWarningCount.value);

export async function refreshReviewCount(): Promise<void> {
  try {
    // Only the warnings the department filter shows, as the Review page lists them.
    const params = hasDepartmentFilter.value
      ? { departments: shownDepartments.value.map((department) => department._id).join(',') }
      : undefined;
    const { data } = await api.get<Partial<ReviewCounts>>('/reviews/count', { params });
    openReviewCount.value = data.open ?? 0;
    reviewWarningCount.value = data.warnings ?? 0;
  } catch {
    // The count is only a hint; the page itself reports a failure to load.
  }
}

let following = false;

/** Keeps the count up to date while the app is open, for a device that can review. */
export function followReviewCount(): void {
  if (following) return;
  following = true;
  void refreshReviewCount();
  socket.on('reviews', refreshReviewCount);
  watch(shownDepartments, () => void refreshReviewCount());
}
