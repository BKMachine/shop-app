<template>
  <!-- The app-wide department filter: Home, Schedule, Status and the Review warnings follow it. -->
  <v-menu :close-on-content-click="false" location="bottom end">
    <template #activator="{ props: activatorProps }">
      <v-btn
        v-bind="activatorProps"
        :aria-label="`Departments: ${departmentFilterLabel}`"
        class="department-filter"
        :class="{ 'department-filter--active': hasDepartmentFilter }"
        :color="hasDepartmentFilter ? 'primary' : undefined"
        density="comfortable"
        :prepend-icon="hasDepartmentFilter ? 'mdi-filter' : 'mdi-domain-switch'"
        :title="`Departments: ${departmentFilterLabel}`"
        :variant="hasDepartmentFilter ? 'tonal' : 'text'"
      >
        <span class="department-filter__label">{{ departmentFilterLabel }}</span>
      </v-btn>
    </template>

    <v-list density="compact" min-width="260">
      <v-list-subheader>Show departments</v-list-subheader>
      <template v-if="departments.length">
        <v-list-item density="compact" @click="setAllDepartmentsShown(!allShown)">
          <template #prepend>
            <v-checkbox-btn
              :indeterminate="hasDepartmentFilter && shownDepartments.length > 0"
              :model-value="allShown"
              @click.stop
              @update:model-value="setAllDepartmentsShown(Boolean($event))"
            />
          </template>
          <v-list-item-title>All departments</v-list-item-title>
        </v-list-item>
        <v-list-item
          v-for="department in departments"
          :key="department._id"
          density="compact"
          @click="setDepartmentShown(department._id, !isShown(department._id))"
        >
          <template #prepend>
            <v-checkbox-btn
              :model-value="isShown(department._id)"
              @click.stop
              @update:model-value="setDepartmentShown(department._id, Boolean($event))"
            />
          </template>
          <v-list-item-title>{{ department.name }}</v-list-item-title>
        </v-list-item>
      </template>
      <v-list-item v-else density="compact">
        <v-list-item-title class="text-medium-emphasis">
          {{ departmentsLoaded ? 'No departments yet' : 'Loading…' }}
        </v-list-item-title>
      </v-list-item>
      <v-divider class="my-1" />
      <v-list-item class="department-filter__note" density="compact">
        On this device: Home, Schedule, Status and the Review warnings follow it, Parts can narrow
        to it, and Reports start from it.
      </v-list-item>
    </v-list>
  </v-menu>
</template>

<script setup lang="ts">
import { computed, onMounted } from 'vue';
import {
  departmentFilterLabel,
  departments,
  departmentsLoaded,
  hasDepartmentFilter,
  loadDepartments,
  setAllDepartmentsShown,
  setDepartmentShown,
  shownDepartments,
} from '@/state/departmentFilter';

const allShown = computed(() => !hasDepartmentFilter.value);

function isShown(id: string): boolean {
  return shownDepartments.value.some((department) => department._id === id);
}

onMounted(() => {
  void loadDepartments();
});
</script>

<style scoped>
.department-filter {
  text-transform: none;
  letter-spacing: normal;
}

.department-filter__label {
  max-width: 160px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.department-filter__note {
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
  font-size: 0.75rem;
  max-width: 260px;
}

/* On a phone the icon alone, so the bar's other buttons keep their room. */
@media (max-width: 600px) {
  .department-filter__label {
    display: none;
  }
}
</style>
