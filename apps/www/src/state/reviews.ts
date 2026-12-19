import { computed, ref } from 'vue';
import api from '@/plugins/axios';
import { socket } from '@/plugins/socket';

/** Reviews waiting for a reviewer. */
export const openReviewCount = ref(0);
/** Running tasks whose cycle time looks wrong, from the last check. */
export const reviewWarningCount = ref(0);
/** Everything on the Review page, answers needed and warnings both, for the header's badge. */
export const reviewBadgeCount = computed(() => openReviewCount.value + reviewWarningCount.value);

export async function refreshReviewCount(): Promise<void> {
  try {
    const { data } = await api.get<Partial<ReviewCounts>>('/reviews/count');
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
}
