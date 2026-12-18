<template>
  <div class="folder-helper-field">
    <v-text-field
      v-model="props.part.partFilesPath"
      :hint="helperHint"
      label="Files Path"
      :persistent-hint="hintIsStatus"
      placeholder="M:\Customer\Part"
    >
      <template v-if="helperStatus === 'needs-install' && installerAvailable" #append-inner>
        <v-chip
          color="warning"
          download
          :href="installerHref"
          prepend-icon="mdi-download"
          size="small"
          title="Download the Folder Helper installer for this PC"
          variant="tonal"
        >
          Install Folder Helper
        </v-chip>
      </template>
    </v-text-field>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted } from 'vue';
import { useFolderHelperState } from '@/state/folderHelper';

const props = defineProps<{
  part: Part;
}>();

const {
  helperStatus,
  installerAvailable,
  installerHref,
  isWindowsClient,
  loadFolderHelperManifest,
} = useFolderHelperState();

// Unknown and ready say nothing: the Files button tests the helper on first use.
const statusHint = computed(() => {
  if (!isWindowsClient.value || helperStatus.value === 'not-windows') {
    return 'Opening folders works on Windows PCs only.';
  }
  if (helperStatus.value === 'needs-install') {
    return "Folder Helper isn't installed on this PC, so Files can't open the folder.";
  }
  return '';
});

const hintIsStatus = computed(() => Boolean(statusHint.value));
const helperHint = computed(() => statusHint.value || 'Accepts UNC paths and mapped drive paths.');

onMounted(() => {
  void loadFolderHelperManifest();
});
</script>

<style scoped>
.folder-helper-field {
  width: 100%;
}
</style>
