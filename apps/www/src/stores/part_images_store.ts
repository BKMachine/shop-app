import { defineStore } from 'pinia';
import { ref } from 'vue';
import api from '@/plugins/axios';
import { socket } from '@/plugins/socket';

const REFRESH_DELAY_MS = 500;

/**
 * Picks the image to show for a part: its own, or the nearest assembly's when it has none. The part
 * page and parts table show `part.img` directly, so a missing image stays visible there.
 */
export const usePartImagesStore = defineStore('partImages', () => {
  /** The image to show for each pictured part, by part id. */
  const partImages = ref<PartAssemblyImages>({});
  /** Each job's part id, by job id; loaded the first time a job's image is asked for. */
  const jobPartIds = ref<Record<string, string>>({});
  let jobsLoaded = false;
  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  let jobsRefreshTimer: ReturnType<typeof setTimeout> | undefined;

  async function fetch() {
    try {
      const { data } = await api.get<PartAssemblyImages>('/parts/images');
      partImages.value = data;
    } catch (error) {
      console.error('Failed to load part images:', error);
    }
  }

  async function fetchJobPartIds() {
    try {
      const { data } = await api.get<Record<string, string>>('/jobs/part-ids');
      jobPartIds.value = data;
    } catch (error) {
      console.error('Failed to load job parts:', error);
    }
  }

  function resolve(partId: string | null | undefined, img: string | null | undefined): string {
    return img?.trim() || (partId && partImages.value[partId]) || '';
  }

  /** Same as `resolve`, for a job's part, which is only an id when it isn't populated. */
  function resolvePart(part: string | Pick<Part, '_id' | 'img'> | null | undefined): string {
    return typeof part === 'string' ? resolve(part, '') : resolve(part?._id, part?.img);
  }

  /** The image of a job's part, from the job's id alone. */
  function resolveJob(jobId: string | null | undefined): string {
    if (!jobsLoaded) {
      jobsLoaded = true;
      void fetchJobPartIds();
    }
    return jobId ? resolve(jobPartIds.value[jobId], '') : '';
  }

  // A part's image or its place in an assembly may have changed.
  socket.on('part', () => {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(fetch, REFRESH_DELAY_MS);
  });

  // A new job, or one moved to another part.
  socket.on('job', () => {
    if (!jobsLoaded) return;
    clearTimeout(jobsRefreshTimer);
    jobsRefreshTimer = setTimeout(fetchJobPartIds, REFRESH_DELAY_MS);
  });

  void fetch();

  return { resolve, resolvePart, resolveJob };
});
