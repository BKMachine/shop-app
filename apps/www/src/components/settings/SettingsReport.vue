<template>
  <v-card class="report-settings" rounded="lg">
    <div class="report-settings__hero">
      <div>
        <div class="report-settings__eyebrow">Automated delivery</div>
        <h3 class="report-settings__title">Email Report Recipients</h3>
      </div>

      <div class="report-settings__chips">
        <v-chip prepend-icon="mdi-email-multiple-outline" variant="tonal">
          {{ recipientCount }}
          recipients
        </v-chip>
        <v-chip prepend-icon="mdi-send-outline" variant="tonal">
          {{ toCount }}
          to
        </v-chip>
        <v-chip prepend-icon="mdi-email-outline" variant="tonal">
          {{ ccCount }}
          cc
        </v-chip>
        <v-chip prepend-icon="mdi-briefcase-clock-outline" variant="tonal">
          {{ jobDailyCount }}
          daily job
        </v-chip>
        <v-chip prepend-icon="mdi-calendar-week-outline" variant="tonal">
          {{ jobWeeklyCount }}
          weekly job
        </v-chip>
      </div>
    </div>

    <v-card class="report-settings__composer" rounded="lg" variant="outlined">
      <v-card-text>
        <div class="report-settings__composer-header">
          <div>
            <div class="report-settings__composer-title">Add recipient</div>
            <div class="report-settings__composer-copy">
              Each email address is stored once and can be assigned per report type.
            </div>
          </div>

          <v-btn
            color="primary"
            :disabled="!draftEmail.trim()"
            :loading="addPending"
            prepend-icon="mdi-plus"
            @click="addEmail"
          >
            Add Email
          </v-btn>
        </div>

        <v-text-field
          v-model="draftEmail"
          class="mt-4"
          clearable
          density="comfortable"
          label="Recipient email"
          prepend-inner-icon="mdi-at"
          variant="solo-filled"
          @keydown.enter.prevent="addEmail"
        />
      </v-card-text>
    </v-card>

    <v-card class="report-settings__list mt-4" rounded="lg" variant="outlined">
      <v-progress-linear v-if="loading" color="primary" indeterminate />

      <template v-if="emails.length">
        <v-table class="report-settings__table" density="comfortable">
          <thead>
            <tr>
              <th class="report-settings__recipient-header" rowspan="2">Recipient</th>
              <th class="report-settings__group-header text-center" colspan="2">Tooling Report</th>
              <th class="report-settings__group-header text-center" colspan="2">Job Report</th>
              <th class="report-settings__actions-header text-right" rowspan="2">Actions</th>
            </tr>
            <tr>
              <th
                v-for="toggle in TOGGLES"
                :key="toggle.label"
                class="report-settings__group-subheader text-center"
              >
                {{ toggle.label }}
              </th>
            </tr>
          </thead>

          <tbody>
            <tr v-for="email in emails" :key="email._id" class="report-settings__row">
              <td class="report-settings__recipient-cell">
                <v-text-field
                  v-model="email.email"
                  class="report-settings__email-input"
                  density="comfortable"
                  hide-details
                  label="Email"
                  prepend-inner-icon="mdi-email-outline"
                  variant="solo-filled"
                  @blur="saveEmail(email)"
                  @keydown.enter.prevent="saveEmail(email)"
                />
              </td>
              <td
                v-for="toggle in TOGGLES"
                :key="toggle.label"
                class="report-settings__report-cell"
              >
                <!-- Only on a narrow panel, where the table's header is hidden. -->
                <span aria-hidden="true" class="report-settings__toggle-label">
                  {{ toggle.report }}<b>{{ toggle.label }}</b>
                </span>
                <v-checkbox-btn
                  :aria-label="`${toggle.report} report, ${toggle.label}: ${email.email}`"
                  class="report-settings__checkbox"
                  color="primary"
                  :model-value="toggle.get(email)"
                  @update:model-value="toggle.set(email, Boolean($event))"
                />
              </td>
              <td class="report-settings__actions-cell text-right">
                <v-btn
                  :aria-label="`Delete ${email.email}`"
                  color="error"
                  icon="mdi-delete-outline"
                  variant="text"
                  @click="confirmDeleteEmail(email)"
                />
              </td>
            </tr>
          </tbody>
        </v-table>
      </template>

      <v-card-text v-else class="report-settings__empty">
        <v-icon color="medium-emphasis" icon="mdi-email-lock-outline" size="42" />
        <div class="report-settings__empty-title">No recipients configured yet</div>
        <p class="report-settings__empty-copy">
          Add the first address above, then choose whether it should receive tooling reorder emails
          or daily/weekly job reports.
        </p>
      </v-card-text>
    </v-card>

    <ConfirmDialog
      v-model="deleteConfirmVisible"
      confirm-text="Delete"
      :loading="Boolean(deleteTarget && deletePendingId === deleteTarget._id)"
      title="Delete Recipient?"
      @confirm="deleteConfirmedEmail"
    >
      This will permanently remove {{ deleteTarget?.email || 'this email recipient' }} from report
      delivery.
    </ConfirmDialog>
  </v-card>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import ConfirmDialog from '@/components/ConfirmDialog.vue';
import api from '@/plugins/axios';
import { toastError, toastSuccess } from '@/plugins/vue-toast-notification';

interface Toggle {
  report: string;
  label: string;
  get: (email: EmailReport) => boolean;
  set: (email: EmailReport, value: boolean) => Promise<void>;
}

const TOGGLES: Toggle[] = [
  { report: 'Tooling', label: 'To', get: (email) => email.tooling.to, set: updateToolingTo },
  { report: 'Tooling', label: 'Cc', get: (email) => email.tooling.cc, set: updateToolingCc },
  { report: 'Job', label: 'Daily', get: (email) => email.jobs.daily, set: updateJobDaily },
  { report: 'Job', label: 'Weekly', get: (email) => email.jobs.weekly, set: updateJobWeekly },
];

const emails = ref<EmailReport[]>([]);
const draftEmail = ref('');
const loading = ref(false);
const addPending = ref(false);
const deletePendingId = ref('');
const deleteConfirmVisible = ref(false);
const deleteTarget = ref<EmailReport | null>(null);

const recipientCount = computed(() => emails.value.length);
const toCount = computed(() => emails.value.filter((email) => email.tooling.to).length);
const ccCount = computed(() => emails.value.filter((email) => email.tooling.cc).length);
const jobDailyCount = computed(() => emails.value.filter((email) => email.jobs.daily).length);
const jobWeeklyCount = computed(() => emails.value.filter((email) => email.jobs.weekly).length);

onMounted(() => {
  void fetchEmails();
});

async function fetchEmails() {
  loading.value = true;

  try {
    const { data } = await api.get<EmailReport[]>('/reports');
    emails.value = data.map(normalizeEmailReport);
  } catch {
    toastError('Unable to load report recipients.');
  } finally {
    loading.value = false;
  }
}

async function saveEmail(email: EmailReport) {
  email.email = normalizeEmailAddress(email.email);

  if (!email.email) {
    toastError('Email is required.');
    void fetchEmails();
    return;
  }

  if (!isValidEmail(email.email)) {
    toastError('Enter a valid email address.');
    return;
  }

  const hasDuplicate = emails.value.some(
    (candidate) =>
      candidate._id !== email._id && normalizeEmailAddress(candidate.email) === email.email,
  );

  if (hasDuplicate) {
    toastError('That email address already exists.');
    void fetchEmails();
    return;
  }

  try {
    await api.put('/reports', { report: email });
  } catch {
    toastError('Unable to update report recipient.');
    void fetchEmails();
  }
}

async function addEmail() {
  const email = normalizeEmailAddress(draftEmail.value);
  if (!email) return;

  if (!isValidEmail(email)) {
    toastError('Enter a valid email address.');
    return;
  }

  if (emails.value.some((candidate) => normalizeEmailAddress(candidate.email) === email)) {
    toastError('That email address already exists.');
    return;
  }

  addPending.value = true;

  try {
    const { data } = await api.post<EmailReport>('/reports', {
      report: {
        email,
        tooling: {
          to: toCount.value === 0,
          cc: false,
        },
        jobs: {
          daily: false,
          weekly: false,
        },
      },
    });

    emails.value = [...emails.value, normalizeEmailReport(data)].sort((a, b) =>
      a.email.localeCompare(b.email),
    );
    draftEmail.value = '';
    toastSuccess('Recipient added.');
  } catch {
    toastError('Unable to add report recipient.');
  } finally {
    addPending.value = false;
  }
}

async function updateToolingTo(email: EmailReport, nextValue: boolean) {
  if (!nextValue && isOnlyToolingTo(email._id)) {
    toastError('Tooling report must have at least one To recipient.');
    return;
  }

  email.tooling.to = nextValue;
  await saveEmail(email);
}

async function updateToolingCc(email: EmailReport, nextValue: boolean) {
  email.tooling.cc = nextValue;
  await saveEmail(email);
}

async function updateJobDaily(email: EmailReport, nextValue: boolean) {
  email.jobs.daily = nextValue;
  await saveEmail(email);
}

async function updateJobWeekly(email: EmailReport, nextValue: boolean) {
  email.jobs.weekly = nextValue;
  await saveEmail(email);
}

function confirmDeleteEmail(email: EmailReport) {
  if (isOnlyToolingTo(email._id)) {
    toastError('Tooling report must have at least one To recipient.');
    return;
  }

  deleteTarget.value = email;
  deleteConfirmVisible.value = true;
}

async function deleteConfirmedEmail() {
  if (!deleteTarget.value) return;

  const emailId = deleteTarget.value._id;

  deletePendingId.value = emailId;

  try {
    await api.delete(`/reports/${emailId}`);
    emails.value = emails.value.filter((candidate) => candidate._id !== emailId);
    deleteConfirmVisible.value = false;
    deleteTarget.value = null;
    toastSuccess('Recipient removed.');
  } catch {
    toastError('Unable to remove report recipient.');
  } finally {
    deletePendingId.value = '';
  }
}

function normalizeEmailReport(email: EmailReport): EmailReport {
  return {
    ...email,
    email: normalizeEmailAddress(email.email),
    tooling: {
      to: Boolean(email.tooling?.to),
      cc: Boolean(email.tooling?.cc),
    },
    jobs: {
      daily: Boolean(email.jobs?.daily),
      weekly: Boolean(email.jobs?.weekly),
    },
  };
}

function normalizeEmailAddress(value: string) {
  return String(value ?? '')
    .trim()
    .toLowerCase();
}

function isOnlyToolingTo(emailId: string) {
  return (
    toCount.value === 1 && emails.value.some((email) => email._id === emailId && email.tooling.to)
  );
}

function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}
</script>

<style scoped>
.report-settings {
  padding: 20px;
  container-type: inline-size;
}

.report-settings__hero {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 16px;
}

.report-settings__eyebrow {
  margin-bottom: 6px;
  color: rgb(var(--v-theme-primary));
  font-size: 0.78rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.report-settings__title {
  margin: 0;
  font-size: 1.35rem;
  font-weight: 700;
}

.report-settings__copy {
  max-width: 60ch;
  margin: 8px 0 0;
}

.report-settings__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  justify-content: flex-end;
}

/* Vuetify draws an outlined card in the text colour, which is glaring white on the dark theme. */
.report-settings__composer,
.report-settings__list {
  border-color: rgba(var(--v-theme-on-surface), 0.16);
}

.report-settings__composer-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
}

.report-settings__composer-title {
  font-size: 1rem;
  font-weight: 700;
}

.report-settings__composer-copy {
  margin-top: 4px;
}

.report-settings__table th {
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.report-settings__group-header {
  position: relative;
  padding-bottom: 8px;
}

.report-settings__group-header::after {
  content: "";
  position: absolute;
  right: 12px;
  bottom: 0;
  left: 12px;
  border-bottom: 1px solid rgba(var(--v-theme-on-surface), 0.16);
}

.report-settings__group-subheader {
  font-size: 0.72rem;
  letter-spacing: 0.04em;
  padding-top: 4px;
}

.report-settings__actions-header {
  width: 88px;
}

.report-settings__row td {
  vertical-align: middle;
}

.report-settings__recipient-cell {
  padding-right: 10px;
}

.report-settings__email-input {
  min-width: 0;
}

.report-settings__report-cell {
  width: 90px;
  padding-right: 0;
  padding-left: 0;
}

.report-settings__toggle-label {
  display: none;
}

.report-settings__checkbox {
  justify-content: center;
}

.report-settings__actions-cell {
  width: 88px;
  white-space: nowrap;
}

.report-settings__empty {
  display: grid;
  place-items: center;
  gap: 10px;
  min-height: 220px;
  text-align: center;
}

.report-settings__empty-title {
  font-size: 1rem;
  font-weight: 700;
}

.report-settings__empty-copy {
  max-width: 44ch;
  margin: 0;
}

@container (max-width: 760px) {
  .report-settings__hero,
  .report-settings__composer-header {
    flex-direction: column;
  }

  .report-settings__chips {
    justify-content: flex-start;
  }
}

/* A phone: the address gets its own line, with the four boxes labelled under it. */
@container (max-width: 640px) {
  .report-settings__table thead {
    display: none;
  }

  .report-settings__table :deep(table),
  .report-settings__table tbody {
    display: block;
  }

  .report-settings__row {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    padding: 10px 8px 6px;
    border-bottom: 1px solid rgba(var(--v-theme-on-surface), 0.12);
  }

  .report-settings__row:last-child {
    border-bottom: 0;
  }

  .report-settings__row td {
    width: auto;
    height: auto;
    padding: 0;
    border: 0;
  }

  .report-settings__row .report-settings__recipient-cell {
    grid-row: 1;
    grid-column: 1 / -1;
    padding-right: 46px;
  }

  /* Room for a whole address: the Email label already says what the field is. */
  .report-settings__email-input :deep(.v-field) {
    padding-inline: 0;
  }

  .report-settings__email-input :deep(.v-field__prepend-inner) {
    display: none;
  }

  .report-settings__email-input :deep(.v-field__input) {
    padding-inline: 10px;
    font-size: 0.9375rem;
  }

  .report-settings__email-input :deep(.v-field-label) {
    margin-inline: 10px;
  }

  .report-settings__actions-cell {
    grid-row: 1;
    grid-column: 4;
    justify-self: end;
  }

  .report-settings__row .report-settings__report-cell {
    grid-row: 2;
    padding-top: 8px;
    text-align: center;
  }

  .report-settings__toggle-label {
    display: block;
    color: rgba(var(--v-theme-on-surface), 0.7);
    font-size: 0.75rem;
    line-height: 1.3;
  }

  .report-settings__toggle-label b {
    display: block;
    color: rgb(var(--v-theme-on-surface));
    font-size: 0.8125rem;
  }
}

@media (max-width: 760px) {
  .report-settings {
    padding: 12px;
  }
}
</style>
