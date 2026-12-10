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
  const assemblyImages = ref<PartAssemblyImages>({});
  let refreshTimer: ReturnType<typeof setTimeout> | undefined;

  async function fetch() {
    try {
      const { data } = await api.get<PartAssemblyImages>('/parts/assembly-images');
      assemblyImages.value = data;
    } catch (error) {
      console.error('Failed to load assembly images:', error);
    }
  }

  function resolve(partId: string | null | undefined, img: string | null | undefined): string {
    return img?.trim() || (partId && assemblyImages.value[partId]) || '';
  }

  /** Same as `resolve`, for a job's part, which is only an id when it isn't populated. */
  function resolvePart(part: string | Pick<Part, '_id' | 'img'> | null | undefined): string {
    return typeof part === 'string' ? resolve(part, '') : resolve(part?._id, part?.img);
  }

  // A part's image or its place in an assembly may have changed.
  socket.on('part', () => {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(fetch, REFRESH_DELAY_MS);
  });

  void fetch();

  return { resolve, resolvePart };
});
