import { ref } from 'vue';
import api from '@/plugins/axios';
import { socket } from '@/plugins/socket';

/** Reviews waiting for a reviewer, shown beside the menu link. */
export const openReviewCount = ref(0);

export async function refreshReviewCount(): Promise<void> {
  try {
    const { data } = await api.get<{ open: number }>('/reviews/count');
    openReviewCount.value = data.open;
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
