<template>
  <div v-if="loading" class="d-flex justify-center align-center job-loading">
    <BkLogoSpinner :size="120" />
  </div>

  <v-container v-else class="job-container">
    <div class="job-header-grid py-4">
      <div class="job-header-grid__left">
        <h1 class="job-header-grid__title">{{ pageTitle }}</h1>
      </div>

      <div class="job-header-grid__center">
        <div class="job-header-grid__part-title">{{ partHeaderTitle }}</div>
        <div class="job-header-grid__part-subtitle">{{ partHeaderSubtitle }}</div>
      </div>

      <div class="job-header-grid__right">
        <div class="job-header-grid__chips">
          <div class="job-header-grid__chip-row">
            <v-chip :color="statusColor(draft.status)" density="comfortable">
              {{ statusLabel(draft.status) }}
            </v-chip>
            <JobIdleChip v-if="job" density="comfortable" :job="job" />
            <v-chip :color="priorityColor(draft.priority)" density="comfortable" variant="tonal">
              {{ priorityLabel }}
              Priority
            </v-chip>
            <MaterialSwatch
              :on-hand="draft.materialOnHandOn"
              :ordered="draft.materialOrderedOn"
              size="default"
            />
          </div>
          <div class="job-header-grid__chip-row">
            <v-chip density="comfortable" variant="outlined"> Qty {{ normalizedQty }} </v-chip>
            <JobDueChip
              v-if="draft.dueDate"
              :closed="draft.status === 'closed'"
              density="comfortable"
              :due-date="draft.dueDate"
            >
              Due {{ formatHeaderDate(draft.dueDate) }}
            </JobDueChip>
          </div>
        </div>
      </div>
    </div>

    <div class="tab-bar mb-4">
      <v-tabs v-model="tab" class="tab-bar__tabs" color="primary" show-arrows>
        <v-tab value="general"> General </v-tab>
        <v-tab value="production"> Production </v-tab>
        <v-tab value="shipments"> Shipments </v-tab>
      </v-tabs>
      <div class="tab-bar__actions job-header__actions">
        <v-btn
          v-if="!isCreateRoute"
          :loading="travelerLoading"
          prepend-icon="mdi-printer-outline"
          variant="text"
          @click="requestPrintJobTraveler"
        >
          Traveler
        </v-btn>
        <v-btn
          v-if="!isCreateRoute"
          :disabled="!draft.part"
          prepend-icon="mdi-open-in-app"
          variant="text"
          @click="openJobPart"
        >
          Open Part
        </v-btn>
        <v-tooltip :disabled="!saveBlockedReason" location="bottom" :text="saveBlockedReason">
          <template #activator="{ props: saveTooltipProps }">
            <span v-bind="saveTooltipProps" :class="{ 'mr-2': !showDelete }">
              <v-btn
                color="success"
                density="comfortable"
                :disabled="!canSaveJob"
                :loading="saving"
                prepend-icon="mdi-content-save-outline"
                variant="elevated"
                @click="saveJob"
              >
                {{ isCreateRoute ? 'Create' : 'Save' }}
              </v-btn>
            </span>
          </template>
        </v-tooltip>
        <v-menu v-if="showDelete" location="bottom end">
          <template #activator="{ props: moreMenuProps }">
            <v-btn
              v-bind="moreMenuProps"
              aria-label="More job actions"
              class="mx-1"
              icon="mdi-dots-vertical"
              size="small"
              variant="text"
            />
          </template>
          <v-list density="compact">
            <v-list-item
              base-color="error"
              prepend-icon="mdi-delete-outline"
              title="Delete Job"
              @click="deleteConfirm = true"
            />
          </v-list>
        </v-menu>
      </div>
    </div>

    <v-card>
      <v-window v-model="tab">
        <v-window-item value="general">
          <v-card-text>
            <v-form v-model="valid">
              <JobFormFields
                v-model="draft"
                :due-date-disabled="shipmentScheduleEnabled"
                :due-date-hint="dueDateFieldHint"
              />
            </v-form>
          </v-card-text>
        </v-window-item>

        <v-window-item value="production">
          <v-card-text>
            <div class="production-tab">
              <div class="production-tab__header">
                <div>
                  <div class="text-title-large">Production Tasks</div>
                  <div class="text-body-medium text-medium-emphasis">
                    Start work on a machine, then end each task when that machine run is complete.
                  </div>
                </div>

                <v-btn
                  class="production-tab__start-button"
                  color="success"
                  :disabled="!canOpenStartTaskDialog"
                  :loading="productionTaskLoading"
                  prepend-icon="mdi-play"
                  size="x-large"
                  @click="openStartTaskDialog"
                >
                  Start Task
                </v-btn>
              </div>

              <div
                v-if="showCreateRouteProductionMessage"
                class="production-tab__empty text-medium-emphasis"
              >
                Save the job before starting production tasks.
              </div>

              <template v-else>
                <div v-if="machinesLoading" class="text-body-medium text-medium-emphasis">
                  Loading machines...
                </div>

                <div v-if="machinesLoadFailed" class="text-body-medium text-error">
                  Unable to load machines. Check the status API connection and try again.
                </div>

                <div
                  v-if="!productionTasks.length"
                  class="production-tab__empty text-medium-emphasis"
                >
                  No production tasks yet.
                </div>

                <div v-else class="production-tab__list">
                  <v-card
                    v-for="(task, index) in productionTasks"
                    :key="task.id"
                    class="production-entry"
                    variant="outlined"
                  >
                    <v-card-text>
                      <div class="production-entry__header mb-4">
                        <div>
                          <div class="text-body-large font-weight-medium">
                            Task {{ index + 1 }}
                            <span v-if="task.op" class="production-entry__op">
                              {{ formatRoutingOp(task.op) }}
                              <template v-if="task.operation"> · {{ task.operation }}</template>
                            </span>
                          </div>
                          <div class="text-body-medium text-medium-emphasis">
                            {{ task.machineName }}
                            • {{ machineTypeLabel(task.machineType) }}
                          </div>
                        </div>
                        <v-chip
                          :color="task.endedAt ? 'grey' : 'success'"
                          size="small"
                          variant="tonal"
                        >
                          {{ task.endedAt ? 'Ended' : 'Active' }}
                        </v-chip>
                      </div>

                      <div class="production-entry__grid">
                        <div>
                          <div class="production-entry__label">Machine</div>
                          <div class="production-entry__value">{{ task.machineName }}</div>
                        </div>
                        <div>
                          <div class="production-entry__label">Started</div>
                          <div class="production-entry__value">
                            {{ formatTaskDateTime(task.startedAt) }}
                          </div>
                        </div>
                        <div>
                          <div class="production-entry__label">Ended</div>
                          <div class="production-entry__value">
                            {{ task.endedAt ? formatTaskDateTime(task.endedAt) : 'In progress' }}
                          </div>
                        </div>
                        <div>
                          <div class="production-entry__label">Duration</div>
                          <div class="production-entry__value">{{ formatTaskDuration(task) }}</div>
                        </div>
                        <div>
                          <div class="production-entry__label">Parts per cycle</div>
                          <div class="production-entry__value production-entry__parts">
                            {{ task.partsPerCount ?? 1 }}
                            <v-btn
                              :aria-label="`Change parts per cycle for task ${index + 1}`"
                              density="comfortable"
                              :disabled="productionTaskLoading"
                              icon="mdi-pencil-outline"
                              size="small"
                              title="Change parts per cycle"
                              variant="text"
                              @click="requestPartsPerCount(task.id)"
                            />
                          </div>
                        </div>
                        <div class="production-entry__action">
                          <v-btn
                            v-if="!task.endedAt"
                            color="primary"
                            :disabled="productionTaskLoading"
                            variant="flat"
                            @click="requestEndProductionTask(task.id)"
                          >
                            End Task
                          </v-btn>
                          <v-btn
                            v-else-if="job?.status !== 'closed'"
                            :disabled="productionTaskLoading"
                            prepend-icon="mdi-restore"
                            variant="outlined"
                            @click="requestReopenProductionTask(task.id)"
                          >
                            Reopen Task
                          </v-btn>
                        </div>
                      </div>
                      <div
                        v-if="task.runs && task.runs.length > 1"
                        class="production-entry__runs mt-4"
                      >
                        <div class="production-entry__label">Runs</div>
                        <div
                          v-for="(run, runIndex) in task.runs"
                          :key="runIndex"
                          class="production-entry__value text-body-medium"
                        >
                          {{ runIndex + 1 }}. {{ formatTaskDateTime(run.startedAt) }} –
                          {{ run.endedAt ? formatTaskDateTime(run.endedAt) : 'In progress' }}
                        </div>
                      </div>
                    </v-card-text>
                  </v-card>
                </div>
              </template>
            </div>
          </v-card-text>
        </v-window-item>

        <v-window-item value="shipments">
          <v-card-text>
            <div class="shipments-tab">
              <div class="shipment-progress-grid">
                <v-card class="shipment-progress-card" variant="outlined">
                  <v-card-text>
                    <div class="shipment-progress-card__label">Total Qty</div>
                    <div class="shipment-progress-card__value">{{ normalizedQty }}</div>
                  </v-card-text>
                </v-card>
                <v-card class="shipment-progress-card" variant="outlined">
                  <v-card-text>
                    <div class="shipment-progress-card__label">Shipped</div>
                    <div class="shipment-progress-card__value-row">
                      <div class="shipment-progress-card__value">{{ shippedQty }}</div>
                      <v-chip v-if="isOverShipped" color="error" size="small" variant="tonal">
                        Over by {{ overShippedQty }}
                      </v-chip>
                    </div>
                  </v-card-text>
                </v-card>
                <v-card class="shipment-progress-card" variant="outlined">
                  <v-card-text>
                    <div class="shipment-progress-card__label">Left To Ship</div>
                    <div class="shipment-progress-card__value">{{ remainingShipmentQty }}</div>
                  </v-card-text>
                </v-card>
              </div>

              <div class="shipment-columns">
                <section class="shipment-section">
                  <div class="shipment-section__header">
                    <div>
                      <div class="text-title-large">Planned Shipments</div>
                      <div class="text-body-medium text-medium-emphasis">
                        One row per PO line. Ship copies a row into Recorded Shipments.
                      </div>
                    </div>
                    <div
                      class="shipment-section__total"
                      :class="plannedShipmentQtyGap === 0 ? 'text-medium-emphasis' : 'text-warning'"
                    >
                      Planned {{ plannedShipmentTotalQty }} of {{ normalizedQty }}
                    </div>
                  </div>

                  <div class="shipment-table shipment-table--planned">
                    <div aria-hidden="true" class="shipment-table__head">
                      <span>#</span>
                      <span>Line ID</span>
                      <span>PO</span>
                      <span>Ship by</span>
                      <span>Qty</span>
                      <span>Status</span>
                      <span />
                    </div>
                    <div
                      v-for="(entry, index) in draft.shipmentSchedule"
                      :key="index"
                      class="shipment-table__row"
                      :class="{ 'shipment-table__row--done': isPlannedShipmentShipped(index) }"
                    >
                      <span
                        class="shipment-table__index"
                        :title="plannedShipmentStatusLabel(index)"
                      >
                        {{ index + 1 }}
                        <v-icon
                          v-if="plannedShipmentShippedQtyAt(index) > 0"
                          class="shipment-table__index-icon"
                          :color="plannedShipmentStatusColor(index)"
                          :icon="
                            isPlannedShipmentShipped(index) ? 'mdi-check' : 'mdi-circle-half-full'
                          "
                          size="14"
                        />
                      </span>
                      <v-text-field
                        :aria-label="`Planned shipment ${index + 1} line ID`"
                        class="shipment-table__line"
                        density="compact"
                        hide-details
                        :label="narrowLabel('Line ID')"
                        :model-value="entry.lineId"
                        variant="outlined"
                        @update:model-value="updateShipmentScheduleEntry(index, { lineId: $event })"
                      />
                      <v-text-field
                        :aria-label="`Planned shipment ${index + 1} PO`"
                        class="shipment-table__po"
                        density="compact"
                        hide-details
                        :label="narrowLabel('PO')"
                        :model-value="entry.po"
                        variant="outlined"
                        @update:model-value="updateShipmentSchedulePo(index, $event)"
                      />
                      <ShipmentDateField
                        :aria-label="`Planned shipment ${index + 1} ship-by date`"
                        class="shipment-table__date"
                        density="compact"
                        :error-messages="shipmentScheduleDateError(index)"
                        hide-details="auto"
                        :label="narrowLabel('Ship by')"
                        :max="MAX_SHIPMENT_DATE"
                        :min="MIN_SHIPMENT_DATE"
                        :model-value="entry.shipDate"
                        variant="outlined"
                        @update:model-value="updateShipmentScheduleShipDate(index, $event)"
                      />
                      <v-text-field
                        :aria-label="`Planned shipment ${index + 1} qty`"
                        class="shipment-table__qty"
                        density="compact"
                        :disabled="draft.shipmentSchedule.length === 1"
                        hide-details
                        inputmode="numeric"
                        :label="narrowLabel('Qty')"
                        :model-value="shipmentScheduleQtyInputValue(index)"
                        :title="
                          draft.shipmentSchedule.length === 1
                            ? 'One planned shipment carries the whole job qty.'
                            : undefined
                        "
                        variant="outlined"
                        @input="keepDigitsInInput"
                        @update:model-value="updateShipmentScheduleQty(index, $event)"
                      />
                      <div class="shipment-table__status">
                        <v-chip
                          :color="plannedShipmentStatusColor(index)"
                          size="small"
                          variant="tonal"
                        >
                          {{ plannedShipmentStatusLabel(index) }}
                        </v-chip>
                      </div>
                      <div class="shipment-table__actions">
                        <v-btn
                          :aria-label="`Ship planned shipment ${index + 1}`"
                          class="shipment-table__ship"
                          :disabled="!canRecordPlannedShipment(index)"
                          prepend-icon="mdi-truck-fast-outline"
                          size="small"
                          variant="text"
                          @click="recordPlannedShipment(index)"
                        >
                          Ship
                        </v-btn>
                        <v-btn
                          :aria-label="`Remove planned shipment ${index + 1}`"
                          :disabled="draft.shipmentSchedule.length === 1"
                          icon="mdi-delete-outline"
                          size="small"
                          variant="text"
                          @click="removeShipmentScheduleEntry(index)"
                        />
                      </div>
                    </div>
                  </div>

                  <v-alert
                    v-if="draft.shipmentSchedule.length > 1 && plannedShipmentQtyGap !== 0"
                    class="mt-3"
                    density="compact"
                    type="warning"
                    variant="tonal"
                  >
                    <div class="shipment-plan-gap">
                      <span>{{ plannedShipmentGapMessage }}</span>
                      <div class="shipment-plan-gap__actions">
                        <v-btn
                          v-if="canFixPlannedQtyOnLastRow()"
                          size="small"
                          variant="text"
                          @click="fixPlannedQtyOnLastRow"
                        >
                          {{
                            plannedShipmentQtyGap > 0
                              ? `Add ${plannedShipmentQtyGap} to row ${draft.shipmentSchedule.length}`
                              : `Take ${-plannedShipmentQtyGap} off row ${draft.shipmentSchedule.length}`
                          }}
                        </v-btn>
                      </div>
                    </div>
                  </v-alert>

                  <div class="shipment-section__actions">
                    <v-btn
                      prepend-icon="mdi-plus"
                      variant="text"
                      @click="addShipmentScheduleRows(1)"
                    >
                      Add Row
                    </v-btn>
                    <v-menu location="bottom start">
                      <template #activator="{ props: addRowsMenuProps }">
                        <v-btn v-bind="addRowsMenuProps" append-icon="mdi-menu-down" variant="text">
                          Add Rows
                        </v-btn>
                      </template>
                      <v-card class="shipment-add-rows">
                        <div class="text-medium-emphasis mb-2">How many rows to add?</div>
                        <div class="shipment-add-rows__grid">
                          <v-btn
                            v-for="count in ADD_ROW_COUNTS"
                            :key="count"
                            size="small"
                            variant="tonal"
                            @click="addShipmentScheduleRows(count)"
                          >
                            {{ count }}
                          </v-btn>
                        </div>
                      </v-card>
                    </v-menu>
                    <v-btn
                      :disabled="!canSplitShipmentScheduleEvenly()"
                      prepend-icon="mdi-equal-box"
                      variant="text"
                      @click="splitShipmentScheduleEvenly"
                    >
                      Split Qty Evenly
                    </v-btn>
                  </div>
                </section>

                <section class="shipment-section">
                  <div class="shipment-section__header">
                    <div>
                      <div class="text-title-large">Recorded Shipments</div>
                      <div class="text-body-medium text-medium-emphasis">
                        What actually shipped. Fix the PO or line ID here if it differs from the
                        plan.
                      </div>
                    </div>
                    <div class="shipment-section__total text-medium-emphasis">
                      Shipped {{ shippedQty }} of {{ normalizedQty }}
                    </div>
                  </div>

                  <div
                    v-if="draft.shipmentRecords.length"
                    class="shipment-table shipment-table--recorded"
                  >
                    <div aria-hidden="true" class="shipment-table__head">
                      <span>#</span>
                      <span>Line ID</span>
                      <span>PO</span>
                      <span>Shipped on</span>
                      <span>Qty</span>
                      <span>Fills</span>
                      <span />
                    </div>
                    <div
                      v-for="(entry, index) in draft.shipmentRecords"
                      :key="entry.id"
                      class="shipment-table__row"
                    >
                      <span class="shipment-table__index">{{ index + 1 }}</span>
                      <v-text-field
                        :aria-label="`Shipment ${index + 1} line ID`"
                        class="shipment-table__line"
                        density="compact"
                        hide-details
                        :label="narrowLabel('Line ID')"
                        :model-value="entry.lineId"
                        variant="outlined"
                        @update:model-value="updateShipmentRecord(index, { lineId: $event })"
                      />
                      <v-text-field
                        :aria-label="`Shipment ${index + 1} PO`"
                        class="shipment-table__po"
                        density="compact"
                        hide-details
                        :label="narrowLabel('PO')"
                        :model-value="entry.po"
                        variant="outlined"
                        @update:model-value="updateShipmentRecord(index, { po: $event })"
                      />
                      <ShipmentDateField
                        :aria-label="`Shipment ${index + 1} shipped on`"
                        class="shipment-table__date"
                        density="compact"
                        :error-messages="shipmentDateRangeError(entry.shippedAt)"
                        hide-details="auto"
                        :label="narrowLabel('Shipped on')"
                        :max="MAX_SHIPMENT_DATE"
                        :min="MIN_SHIPMENT_DATE"
                        :model-value="entry.shippedAt"
                        variant="outlined"
                        @update:model-value="updateShipmentRecord(index, { shippedAt: $event })"
                      />
                      <v-text-field
                        :aria-label="`Shipment ${index + 1} qty`"
                        class="shipment-table__qty"
                        density="compact"
                        hide-details
                        inputmode="numeric"
                        :label="narrowLabel('Qty')"
                        :model-value="entry.qty"
                        variant="outlined"
                        @input="keepDigitsInInput"
                        @update:model-value="
                          updateShipmentRecord(index, { qty: digitsOnly($event) })
                        "
                      />
                      <div class="shipment-table__status text-body-medium text-medium-emphasis">
                        {{ shipmentRecordFillsLabel(index) }}
                      </div>
                      <div class="shipment-table__actions">
                        <v-btn
                          :aria-label="`Remove shipment ${index + 1}`"
                          icon="mdi-delete-outline"
                          size="small"
                          variant="text"
                          @click="removeShipmentRecord(index)"
                        />
                      </div>
                    </div>
                  </div>
                  <div v-else class="shipment-section__empty text-body-medium text-medium-emphasis">
                    Nothing recorded yet. Use Ship on a planned row, or Add Shipment for one that
                    wasn't planned.
                  </div>

                  <div class="shipment-section__actions">
                    <v-btn
                      prepend-icon="mdi-truck-plus-outline"
                      variant="text"
                      @click="addShipmentRecord()"
                    >
                      Add Shipment
                    </v-btn>
                  </div>
                </section>
              </div>
            </div>
          </v-card-text>
        </v-window-item>
      </v-window>
    </v-card>

    <v-dialog v-model="deleteConfirm" max-width="420">
      <v-card>
        <v-card-title>Delete Job?</v-card-title>
        <v-card-text>
          This will permanently remove
          <strong v-if="job">job #{{ job.jobNumber }}</strong>
          <span v-else>this job</span>.
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="deleteConfirm = false">Cancel</v-btn>
          <v-btn color="error" :loading="deleting" @click="deleteJob">Delete</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="printClosedConfirm" max-width="420">
      <v-card>
        <v-card-title>Print Closed Job Traveler?</v-card-title>
        <v-card-text>
          <div>
            <strong v-if="job">Job #{{ job.jobNumber }}</strong>
            <span v-else>This job</span>
            is closed. Are you sure you want to print the traveler?
          </div>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="printClosedConfirm = false">Cancel</v-btn>
          <v-btn color="warning" :loading="travelerLoading" @click="confirmPrintJobTraveler">
            Print Traveler
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="closeAfterShipmentConfirm" max-width="460">
      <v-card>
        <v-card-title>Close Fully Shipped Job?</v-card-title>
        <v-card-text>
          <div>
            Recorded shipments now leave this job with nothing left to ship.
            <span v-if="isOverShipped"> It is currently over by {{ overShippedQty }}.</span>
          </div>
          <div class="text-medium-emphasis mt-3">
            Do you want to close the job as part of this save?
          </div>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="closeAfterShipmentConfirm = false">Cancel</v-btn>
          <v-btn variant="text" @click="confirmSaveWithOpenJob">Keep Open</v-btn>
          <v-btn color="primary" @click="confirmSaveWithClosedJob">Close Job</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="startTaskDialog" max-width="720">
      <v-card>
        <v-card-title>Start Task</v-card-title>
        <v-card-text>
          <div v-if="job">Choose the machine to start for Job #{{ job.jobNumber }}.</div>
          <div v-if="jobSummaryDetails" class="production-dialog__details mt-3">
            {{ jobSummaryDetails }}
          </div>
          <div v-if="draftIsAltered" class="text-medium-emphasis mt-3">
            Unsaved changes on this page will be discarded.
          </div>

          <v-row class="mt-2">
            <v-col cols="12" md="4">
              <v-select
                clearable
                hide-details
                item-title="displayName"
                item-value="id"
                :items="machineOptionsByType.mill"
                label="Mill"
                :model-value="selectedStartTaskMachineIds.mill"
                @update:model-value="updateStartTaskMachineSelection('mill', $event)"
              >
                <template #item="{ props, item }">
                  <v-list-item v-bind="props" title="">
                    <div class="machine-option__row">
                      <span>{{ machineDisplayName(item) }}</span>
                      <span
                        class="machine-option__status-dot"
                        :class="machineAvailabilityClass(item)"
                      />
                    </div>
                  </v-list-item>
                </template>

                <template #selection="{ item }">
                  <div class="machine-option__row machine-option__row--selection">
                    <span>{{ machineDisplayName(item) }}</span>
                    <span
                      class="machine-option__status-dot"
                      :class="machineAvailabilityClass(item)"
                    />
                  </div>
                </template>
              </v-select>
            </v-col>
            <v-col cols="12" md="4">
              <v-select
                clearable
                hide-details
                item-title="displayName"
                item-value="id"
                :items="machineOptionsByType.lathe"
                label="Lathe"
                :model-value="selectedStartTaskMachineIds.lathe"
                @update:model-value="updateStartTaskMachineSelection('lathe', $event)"
              >
                <template #item="{ props, item }">
                  <v-list-item v-bind="props" title="">
                    <div class="machine-option__row">
                      <span>{{ machineDisplayName(item) }}</span>
                      <span
                        class="machine-option__status-dot"
                        :class="machineAvailabilityClass(item)"
                      />
                    </div>
                  </v-list-item>
                </template>

                <template #selection="{ item }">
                  <div class="machine-option__row machine-option__row--selection">
                    <span>{{ machineDisplayName(item) }}</span>
                    <span
                      class="machine-option__status-dot"
                      :class="machineAvailabilityClass(item)"
                    />
                  </div>
                </template>
              </v-select>
            </v-col>
            <v-col cols="12" md="4">
              <v-select
                clearable
                hide-details
                item-title="displayName"
                item-value="id"
                :items="machineOptionsByType.swiss"
                label="Swiss"
                :model-value="selectedStartTaskMachineIds.swiss"
                @update:model-value="updateStartTaskMachineSelection('swiss', $event)"
              >
                <template #item="{ props, item }">
                  <v-list-item v-bind="props" title="">
                    <div class="machine-option__row">
                      <span>{{ machineDisplayName(item) }}</span>
                      <span
                        class="machine-option__status-dot"
                        :class="machineAvailabilityClass(item)"
                      />
                    </div>
                  </v-list-item>
                </template>

                <template #selection="{ item }">
                  <div class="machine-option__row machine-option__row--selection">
                    <span>{{ machineDisplayName(item) }}</span>
                    <span
                      class="machine-option__status-dot"
                      :class="machineAvailabilityClass(item)"
                    />
                  </div>
                </template>
              </v-select>
            </v-col>
          </v-row>

          <div v-if="selectedStartTaskMachine" class="text-body-medium mt-4">
            Selected machine: {{ selectedStartTaskMachine.displayName }}
          </div>

          <v-select
            v-if="jobRouting.length && selectedStartTaskMachine"
            v-model="selectedStartTaskOp"
            class="mt-4"
            clearable
            :disabled="!startTaskDepartmentOps.length"
            :hint="startTaskOpHint"
            item-title="title"
            item-value="value"
            :items="startTaskOpOptions"
            label="Operation"
            persistent-hint
          >
            <template #item="{ props, item }">
              <v-list-item v-bind="props" :subtitle="item.subtitle">
                <template v-if="item.suggested" #append>
                  <v-chip color="success" size="x-small" variant="tonal">Next</v-chip>
                </template>
              </v-list-item>
            </template>
          </v-select>

          <v-number-input
            v-if="selectedStartTaskMachine"
            v-model="startTaskPartsPerCount"
            class="mt-4 production-dialog__parts"
            control-variant="split"
            :hint="startTaskPartsHint"
            label="Parts per cycle"
            :max="1000"
            :min="1"
            persistent-hint
            :rules="[partsPerCountRule]"
          />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="closeStartTaskDialog">Cancel</v-btn>
          <v-btn
            color="success"
            :disabled="!canConfirmStartTask"
            :loading="productionTaskLoading"
            @click="confirmStartTask"
          >
            Start Task
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog
      max-width="420"
      :model-value="Boolean(partsTaskId)"
      @update:model-value="!$event && closePartsDialog()"
    >
      <v-card>
        <v-card-title>Parts per cycle</v-card-title>
        <v-card-text>
          <div v-if="pendingPartsTask" class="production-dialog__details mb-4">
            {{ taskSummary(pendingPartsTask) }}
          </div>
          <v-number-input
            v-model="partsInput"
            class="production-dialog__parts"
            control-variant="split"
            hint="Each count this task's machine makes is counted as this many parts, the ones already made too."
            label="Parts per cycle"
            :max="1000"
            :min="1"
            persistent-hint
            :rules="[partsPerCountRule]"
            @keydown.enter.prevent="confirmPartsPerCount"
          />
          <div v-if="draftIsAltered" class="text-medium-emphasis mt-3">
            Unsaved changes on this page will be discarded.
          </div>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="closePartsDialog">Cancel</v-btn>
          <v-btn
            color="primary"
            :disabled="!canConfirmPartsPerCount"
            :loading="productionTaskLoading"
            @click="confirmPartsPerCount"
          >
            Save
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog max-width="420" :model-value="Boolean(endTaskConfirmTaskId)">
      <v-card>
        <v-card-title>End Task</v-card-title>
        <v-card-text>
          <div>Are you sure you want to end this task?</div>
          <div v-if="pendingEndTask" class="production-dialog__details mt-3">
            {{ pendingEndTask.machineName }}: {{ machineTypeLabel(pendingEndTask.machineType) }}
          </div>
          <div v-if="jobSummaryDetails" class="text-medium-emphasis mt-2">
            {{ jobSummaryDetails }}
          </div>
          <v-checkbox
            v-model="endTaskFinalForJob"
            class="mt-3"
            :disabled="!canMarkPendingTaskAsFinal"
            hide-details
            label="This is the final task for this job"
          />
          <template v-if="endTaskFinalForJob">
            <v-text-field
              v-model="endTaskActualProductionQty"
              class="mt-3"
              hint="This is separate from the quantity shipped and may exceed the job quantity."
              label="Actual Production Qty"
              min="0"
              persistent-hint
              required
              type="number"
              variant="outlined"
            />
            <div class="text-medium-emphasis mt-2">Job status will move to Machining Complete.</div>
          </template>
          <div v-else-if="!canMarkPendingTaskAsFinal" class="text-medium-emphasis mt-2">
            This job still has other active tasks.
          </div>
          <div v-if="draftIsAltered" class="text-medium-emphasis mt-3">
            Unsaved changes on this page will be discarded.
          </div>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="closeEndTaskDialog">Cancel</v-btn>
          <v-btn
            color="primary"
            :disabled="!canConfirmEndProductionTask"
            :loading="productionTaskLoading"
            @click="confirmEndProductionTask"
          >
            End Task
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog max-width="420" :model-value="Boolean(reopenTaskConfirmTaskId)">
      <v-card>
        <v-card-title>Reopen Task</v-card-title>
        <v-card-text>
          <div>Are you sure you want to reopen this task?</div>
          <div v-if="pendingReopenTask" class="production-dialog__details mt-3">
            {{ pendingReopenTask.machineName }}:
            {{ machineTypeLabel(pendingReopenTask.machineType) }}
          </div>
          <div v-if="jobSummaryDetails" class="text-medium-emphasis mt-2">
            {{ jobSummaryDetails }}
          </div>
          <div class="text-medium-emphasis mt-3">
            A new run will start now. Time between runs is not counted toward the task duration.
          </div>
          <div v-if="job?.status === 'machining_complete'" class="text-medium-emphasis mt-2">
            Job status will move back to In Process.
          </div>
          <div v-if="pendingReopenTaskMachineBusyJobNumber" class="text-warning mt-2">
            This machine currently has an active task on Job #{{
              pendingReopenTaskMachineBusyJobNumber
            }}.
          </div>
          <div v-if="draftIsAltered" class="text-medium-emphasis mt-3">
            Unsaved changes on this page will be discarded.
          </div>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="closeReopenTaskDialog">Cancel</v-btn>
          <v-btn
            color="primary"
            :disabled="!canConfirmReopenProductionTask"
            :loading="productionTaskLoading"
            @click="confirmReopenProductionTask"
          >
            Reopen Task
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </v-container>
</template>

<script setup lang="ts">
import { formatRoutingOp } from '@repo/utilities/parts';
import { calculateTaskBusinessDurationMs } from '@repo/utilities/time';
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useDisplay } from 'vuetify';
import BkLogoSpinner from '@/components/BkLogoSpinner.vue';
import JobDueChip from '@/components/jobs/JobDueChip.vue';
import JobFormFields, {
  type JobDraft,
  type JobShipmentRecordDraftEntry,
  type JobShipmentScheduleDraftEntry,
} from '@/components/jobs/JobFormFields.vue';
import JobIdleChip from '@/components/jobs/JobIdleChip.vue';
import MaterialSwatch from '@/components/jobs/MaterialSwatch.vue';
import ShipmentDateField from '@/components/jobs/ShipmentDateField.vue';
import api, { statusApi } from '@/plugins/axios';
import printer from '@/plugins/printer';
import { toastError } from '@/plugins/vue-toast-notification';
import router from '@/router';
import { isAdmin } from '@/state/device';
import { useJobsStore } from '@/stores/jobs_store';

const JOB_TAB_VALUES = ['general', 'production', 'shipments'] as const;
const { smAndDown } = useDisplay();

type StartTaskMachineOption = MachineInfo & {
  hasRunningTask: boolean;
  runningTaskJobNumber: number | null;
};

type MachineDashboardActivity = Pick<MachineJobDashboardRow, 'machineId' | 'jobNumber'>;

const route = useRoute();
const jobsStore = useJobsStore();

const loading = ref(false);
const saving = ref(false);
const deleting = ref(false);
const travelerLoading = ref(false);
const deleteConfirm = ref(false);
const printClosedConfirm = ref(false);
const closeAfterShipmentConfirm = ref(false);
const machines = ref<StartTaskMachineOption[]>([]);
const machinesLoading = ref(false);
const machinesLoadFailed = ref(false);
const productionTaskLoading = ref(false);
const startTaskDialog = ref(false);
const endTaskConfirmTaskId = ref<string | null>(null);
const endTaskFinalForJob = ref(false);
const endTaskActualProductionQty = ref('');
const reopenTaskConfirmTaskId = ref<string | null>(null);
const startTaskPartsPerCount = ref<number | null>(1);
// What the part's last task for the chosen op was set to, which the field starts at.
const startTaskPartsFromLast = ref(1);
const partsTaskId = ref<string | null>(null);
const partsInput = ref<number | null>(1);
const job = ref<Job | null>(null);
const draft = ref(createEmptyDraft());
const createRouteHydrationKey = ref<string | null>(null);
const tab = ref<(typeof JOB_TAB_VALUES)[number]>('general');
const valid = ref(false);
const selectedStartTaskMachineIds = ref<Record<MachineType, string | null>>({
  mill: null,
  lathe: null,
  swiss: null,
});

const isCreateRoute = computed(() => route.name === 'createJob');
const showDelete = computed(() => !isCreateRoute.value && Boolean(job.value) && isAdmin.value);
const pageTitle = computed(() =>
  isCreateRoute.value ? 'New Job' : `Job #${job.value?.jobNumber ?? ''}`,
);
const pageSubtitle = computed(() => {
  if (isCreateRoute.value) return 'Create a new job record';
  if (!job.value) return 'Job details';

  const customerName =
    job.value.customerName ||
    (typeof job.value.customer === 'string' ? '' : job.value.customer?.name || '');
  const partNumber =
    (typeof job.value.part === 'string' ? '' : job.value.part?.part || '') ||
    job.value.partNumber ||
    '';
  const partDescription =
    (typeof job.value.part === 'string' ? '' : job.value.part?.description || '') ||
    job.value.partDescription ||
    '';

  return [customerName, [partNumber, partDescription].filter(Boolean).join(' - ')]
    .filter(Boolean)
    .join(' | ');
});
const partHeaderTitle = computed(() => {
  if (isCreateRoute.value) return 'Select part details';
  if (!job.value) return 'Part details';

  const partNumber =
    (typeof job.value.part === 'string' ? '' : job.value.part?.part || '') ||
    job.value.partNumber ||
    '';
  const partDescription =
    (typeof job.value.part === 'string' ? '' : job.value.part?.description || '') ||
    job.value.partDescription ||
    '';

  return [partNumber, partDescription].filter(Boolean).join(' - ') || 'Part details';
});
const partHeaderSubtitle = computed(() => {
  if (isCreateRoute.value) return 'Customer and part selection live in the General tab';
  if (!job.value) return 'Job details';

  const customerName =
    job.value.customerName ||
    (typeof job.value.customer === 'string' ? '' : job.value.customer?.name || '');

  return customerName || pageSubtitle.value || 'Job details';
});
const shipmentScheduleEnabled = computed(() => draft.value.shipmentSchedule.length > 0);
const plannedShipmentCount = computed(() => draft.value.shipmentSchedule.length);
const totalRecordedShipmentQty = computed(() =>
  draft.value.shipmentRecords.reduce((sum, entry) => sum + Math.max(0, Number(entry.qty) || 0), 0),
);
const shippedQty = computed(() => totalRecordedShipmentQty.value);
const remainingShipmentQty = computed(() =>
  Math.max(normalizedQty.value - totalRecordedShipmentQty.value, 0),
);
const isOverShipped = computed(() => shippedQty.value > normalizedQty.value);
const overShippedQty = computed(() => Math.max(shippedQty.value - normalizedQty.value, 0));
const dueDateFieldHint = computed(() => {
  if (shipmentScheduleEnabled.value) {
    const firstShipDate = draft.value.shipmentSchedule[0]?.shipDate || '';
    return firstShipDate
      ? `Driven by Shipment 1: ${formatRelativeDateLabel(firstShipDate)}`
      : 'Driven by Shipment 1';
  }

  return formatRelativeDateLabel(draft.value.dueDate);
});
const priorityLabel = computed(() => {
  if (draft.value.priority === 'rush') return 'Rush';
  if (draft.value.priority === 'low') return 'Low';
  return 'Normal';
});
const normalizedQty = computed(() => Math.max(1, Number(draft.value.qty) || 1));
const shipmentRecordsChanged = computed(() => {
  const baselineDraft = isCreateRoute.value
    ? createEmptyDraft()
    : job.value
      ? jobToDraft(job.value)
      : null;
  if (!baselineDraft) return false;

  return (
    JSON.stringify(normalizeShipmentRecordsDraft(draft.value)) !==
    JSON.stringify(normalizeShipmentRecordsDraft(baselineDraft))
  );
});
const draftIsAltered = computed(() => {
  const baselineDraft = isCreateRoute.value
    ? createEmptyDraft()
    : job.value
      ? jobToDraft(job.value)
      : null;
  if (!baselineDraft) return false;
  return serializeDraft(draft.value) !== serializeDraft(baselineDraft);
});
const saveValidationError = computed(() =>
  validateDraft(draft.value, job.value?.productionTasks ?? []),
);
const shouldPromptCloseAfterShipmentSave = computed(
  () =>
    shipmentRecordsChanged.value &&
    remainingShipmentQty.value === 0 &&
    draft.value.status !== 'closed',
);
const canSaveJob = computed(() => draftIsAltered.value && !saveValidationError.value);
// Says why Save is greyed out when there are changes that can't be saved yet.
const saveBlockedReason = computed(() =>
  draftIsAltered.value ? saveValidationError.value || '' : '',
);
const productionTasks = computed(() => job.value?.productionTasks ?? []);
const jobSummaryDetails = computed(() => {
  if (!job.value) return '';

  const customerName =
    job.value.customerName ||
    (typeof job.value.customer === 'string' ? '' : job.value.customer?.name || '');
  const partTitle = partHeaderTitle.value;

  return [customerName, partTitle].filter(Boolean).join(': ');
});
const sortedMachines = computed(() =>
  [...machines.value].sort((left, right) =>
    (left.displayName || left.name).localeCompare(right.displayName || right.name),
  ),
);
const machineOptionsByType = computed<Record<MachineType, StartTaskMachineOption[]>>(() => ({
  mill: sortedMachines.value.filter((machine) => machine.type === 'mill'),
  lathe: sortedMachines.value.filter((machine) => machine.type === 'lathe'),
  swiss: sortedMachines.value.filter((machine) => machine.type === 'swiss'),
}));
const selectedStartTaskMachine = computed(() => {
  const selectedMachineIds = Object.values(selectedStartTaskMachineIds.value).filter(Boolean);
  return sortedMachines.value.find((machine) => selectedMachineIds.includes(machine.id)) || null;
});
const pendingEndTask = computed(
  () => productionTasks.value.find((task) => task.id === endTaskConfirmTaskId.value) || null,
);
const canMarkPendingTaskAsFinal = computed(() => {
  if (!pendingEndTask.value) return false;

  const openTaskCount = productionTasks.value.filter((task) => !task.endedAt).length;
  return openTaskCount === 1;
});
const hasValidEndTaskActualProductionQty = computed(() =>
  /^\d+$/.test(endTaskActualProductionQty.value.trim()),
);
const canConfirmEndProductionTask = computed(
  () =>
    !productionTaskLoading.value &&
    Boolean(pendingEndTask.value) &&
    (!endTaskFinalForJob.value ||
      (canMarkPendingTaskAsFinal.value && hasValidEndTaskActualProductionQty.value)),
);
const pendingReopenTask = computed(
  () => productionTasks.value.find((task) => task.id === reopenTaskConfirmTaskId.value) || null,
);
const pendingReopenTaskMachineBusyJobNumber = computed(() => {
  if (!pendingReopenTask.value) return null;

  const machine = machines.value.find(
    (currentMachine) => currentMachine.id === pendingReopenTask.value?.machineId,
  );
  if (!machine?.hasRunningTask) return null;
  if (machine.runningTaskJobNumber === job.value?.jobNumber) return null;
  return machine.runningTaskJobNumber;
});
const pendingPartsTask = computed(
  () => productionTasks.value.find((task) => task.id === partsTaskId.value) || null,
);
const canConfirmPartsPerCount = computed(() => {
  const parts = partsPerCountValue(partsInput.value);
  return (
    !productionTaskLoading.value &&
    parts !== null &&
    parts !== (pendingPartsTask.value?.partsPerCount ?? 1)
  );
});
const canConfirmReopenProductionTask = computed(
  () =>
    !productionTaskLoading.value &&
    Boolean(pendingReopenTask.value?.endedAt) &&
    job.value?.status !== 'closed',
);
const showCreateRouteProductionMessage = computed(() => isCreateRoute.value || !job.value);
const canOpenStartTaskDialog = computed(
  () =>
    !showCreateRouteProductionMessage.value &&
    !machinesLoading.value &&
    !machinesLoadFailed.value &&
    !productionTaskLoading.value &&
    machines.value.length > 0 &&
    job.value?.status !== 'closed',
);
const canConfirmStartTask = computed(
  () =>
    canOpenStartTaskDialog.value &&
    Boolean(selectedStartTaskMachine.value) &&
    partsPerCountValue(startTaskPartsPerCount.value) !== null,
);
const startTaskPartsHint = computed(() =>
  startTaskPartsFromLast.value > 1
    ? `This op's last task made ${startTaskPartsFromLast.value} parts per cycle.`
    : 'Parts each machine cycle makes, such as 2 on a 2-up fixture.',
);
const selectedStartTaskOp = ref<number | null>(null);
const jobRouting = computed<RoutingOperation[]>(() => {
  const jobPart = job.value?.part;
  return jobPart && typeof jobPart === 'object' ? (jobPart.routing ?? []) : [];
});
// Departments are grouped by the machine types they run (DTs, Robodrill and 3 Axis are all mills),
// so a machine can take any op routed to a department running its type, not only its own.
const departmentMachineTypes = computed(() => {
  const typesByDepartment = new Map<string, Set<MachineType>>();
  for (const machine of machines.value) {
    if (!machine.departmentId) continue;
    const types = typesByDepartment.get(machine.departmentId) ?? new Set<MachineType>();
    types.add(machine.type);
    typesByDepartment.set(machine.departmentId, types);
  }
  return typesByDepartment;
});
const departmentNameById = computed(
  () =>
    new Map(
      machines.value
        .filter((machine) => machine.departmentId && machine.department)
        .map((machine) => [machine.departmentId as string, machine.department]),
    ),
);
const startTaskDepartmentOps = computed(() => {
  const machine = selectedStartTaskMachine.value;
  if (!machine) return [];
  return jobRouting.value.filter(
    (operation) =>
      Boolean(operation.department) &&
      (operation.department === machine.departmentId ||
        Boolean(departmentMachineTypes.value.get(operation.department ?? '')?.has(machine.type))),
  );
});
const startedTaskOps = computed(
  () => new Set(productionTasks.value.map((task) => task.op).filter(Boolean)),
);
// Next op: the first op in routing order, among those this machine can run, not yet started.
const suggestedStartTaskOp = computed(
  () =>
    startTaskDepartmentOps.value.find((operation) => !startedTaskOps.value.has(operation.op)) ??
    null,
);
const startTaskOpOptions = computed(() =>
  startTaskDepartmentOps.value.map((operation) => {
    const otherDepartment =
      operation.department !== selectedStartTaskMachine.value?.departmentId
        ? departmentNameById.value.get(operation.department ?? '')
        : undefined;
    const started = startedTaskOps.value.has(operation.op) ? 'Already started on this job' : '';
    return {
      title: [formatRoutingOp(operation.op), operation.operation].filter(Boolean).join(' · '),
      value: operation.op,
      subtitle: [otherDepartment, started].filter(Boolean).join(' · ') || undefined,
      suggested: operation.op === suggestedStartTaskOp.value?.op,
    };
  }),
);
const startTaskOpHint = computed(() => {
  const machineType = selectedStartTaskMachine.value?.type;
  const groupName = machineType ? machineTypeLabel(machineType).toLowerCase() : 'this machine';
  if (!startTaskDepartmentOps.value.length) return `No routing ops for ${groupName} departments.`;
  if (!suggestedStartTaskOp.value) return `Every ${groupName} op has been started.`;
  return `Suggested next ${groupName} op.`;
});

watch(
  () => selectedStartTaskMachine.value?.id,
  () => {
    selectedStartTaskOp.value = suggestedStartTaskOp.value?.op ?? null;
  },
);

// Starts at what the part's last task for the op was set to, as a setup is usually used again.
watch([startTaskDialog, selectedStartTaskOp], async ([open, op]) => {
  const part = job.value?.part;
  const partId = part && typeof part === 'object' ? part._id : part;
  if (!open || !partId) return;
  let parts = 1;
  try {
    const { data } = await api.get<{ partsPerCount: number }>('/jobs/parts-per-count', {
      params: { part: partId, ...(op ? { op } : {}) },
    });
    parts = partsPerCountValue(data.partsPerCount) ?? 1;
  } catch {
    // Left at 1, which the operator can change.
  }
  if (!startTaskDialog.value || selectedStartTaskOp.value !== op) return;
  startTaskPartsFromLast.value = parts;
  startTaskPartsPerCount.value = parts;
});

watch(
  () => route.fullPath,
  () => {
    void syncRouteState();
  },
);

watch(tab, (value) => {
  syncTabToQuery(value);
});

watch(
  () => draft.value.customerPo,
  (value) => {
    if (!draft.value.shipmentSchedule.length) return;
    if (draft.value.shipmentSchedule[0]?.po === value) return;

    draft.value = {
      ...draft.value,
      shipmentSchedule: draft.value.shipmentSchedule.map((entry, index) =>
        index === 0
          ? {
              ...entry,
              po: value,
            }
          : entry,
      ),
    };
  },
  { immediate: true },
);

onMounted(async () => {
  await syncRouteState();
  await fetchMachines();
});

function createEmptyDraft(): JobDraft {
  const defaultDueDate = defaultDueDateValue();

  return {
    customer: null,
    part: null,
    qty: '1',
    actualProductionQty: '',
    status: 'open',
    dueDate: defaultDueDate,
    startedOn: '',
    completedOn: '',
    materialOrderedOn: '',
    materialOnHandOn: '',
    customerPo: '',
    priority: 'normal',
    notes: '',
    shipmentSchedule: [createSingleShipmentScheduleDraftEntry(defaultDueDate, '1')],
    shipmentRecords: [],
  };
}

function defaultDueDateValue() {
  const date = new Date();
  date.setMonth(date.getMonth() + 1);
  return date.toLocaleDateString('en-CA');
}

function currentDateInputValue() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function currentTimestampValue() {
  return new Date().toISOString();
}

function firstRouteQueryValue(value: unknown) {
  return Array.isArray(value) ? value[0] : value;
}

function createDraftFromRouteQuery() {
  const nextDraft = createEmptyDraft();
  const customerQuery = firstRouteQueryValue(route.query.customer);
  const partQuery = firstRouteQueryValue(route.query.part);

  if (typeof customerQuery === 'string' && customerQuery.trim()) {
    nextDraft.customer = customerQuery.trim();
  }

  if (typeof partQuery === 'string' && partQuery.trim()) {
    nextDraft.part = partQuery.trim();
  }

  return nextDraft;
}

function currentCreateRouteHydrationKey() {
  const customerQuery = firstRouteQueryValue(route.query.customer);
  const partQuery = firstRouteQueryValue(route.query.part);

  return JSON.stringify({
    name: route.name,
    customer: typeof customerQuery === 'string' ? customerQuery.trim() : '',
    part: typeof partQuery === 'string' ? partQuery.trim() : '',
  });
}

function serializeDraft(value: JobDraft) {
  return JSON.stringify({
    customer: value.customer || null,
    part: value.part || null,
    qty: Math.max(1, Number(value.qty) || 1),
    actualProductionQty: value.actualProductionQty.trim(),
    status: value.status,
    dueDate: value.dueDate || '',
    startedOn: value.startedOn || '',
    completedOn: value.completedOn || '',
    materialOrderedOn: value.materialOrderedOn || '',
    materialOnHandOn: value.materialOnHandOn || '',
    customerPo: value.customerPo.trim(),
    priority: value.priority,
    notes: value.notes.trim(),
    shipmentSchedule: normalizeShipmentScheduleDraft(value),
    shipmentRecords: normalizeShipmentRecordsDraft(value),
  });
}

function dateInputValue(value: string | Date | null | undefined) {
  if (!value) return '';

  if (typeof value === 'string') {
    const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) return `${match[1]}-${match[2]}-${match[3]}`;
  }

  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';

  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function jobToDraft(currentJob: Job): JobDraft {
  const fallbackShipDate = dateInputValue(currentJob.dueDate) || defaultDueDateValue();
  const shipmentSchedule = currentJob.shipmentSchedule?.length
    ? currentJob.shipmentSchedule.map((entry) => ({
        shipDate: dateInputValue(entry.shipDate),
        qty: String(Math.max(1, Number(entry.qty) || 1)),
        po: entry.po || '',
        lineId: entry.lineId || '',
      }))
    : [createSingleShipmentScheduleDraftEntry(fallbackShipDate, String(currentJob.qty))];

  return {
    customer:
      typeof currentJob.customer === 'string'
        ? currentJob.customer
        : currentJob.customer?._id || null,
    part: typeof currentJob.part === 'string' ? currentJob.part : currentJob.part?._id || null,
    qty: String(Math.max(1, Number(currentJob.qty) || 1)),
    actualProductionQty:
      currentJob.actualProductionQty == null ? '' : String(currentJob.actualProductionQty),
    status: currentJob.status,
    dueDate: dateInputValue(currentJob.dueDate),
    startedOn: dateInputValue(currentJob.startedOn),
    completedOn: dateInputValue(currentJob.completedOn),
    materialOrderedOn: dateInputValue(currentJob.materialOrderedOn),
    materialOnHandOn: dateInputValue(currentJob.materialOnHandOn),
    customerPo: currentJob.customerPo || '',
    priority: currentJob.priority || 'normal',
    notes: currentJob.notes || '',
    shipmentSchedule,
    shipmentRecords: (currentJob.shipmentRecords || []).map((entry) => ({
      id: entry.id,
      shippedAt: dateInputValue(entry.shippedAt),
      qty: String(Math.max(1, Number(entry.qty) || 1)),
      po: entry.po || '',
      lineId: entry.lineId || '',
    })),
  };
}

function validateDraft(nextDraft: JobDraft, existingProductionTasks: JobProductionTask[]) {
  if (!nextDraft.customer) return 'Select a customer.';
  if (!nextDraft.part) return 'Select a part.';
  if (Math.max(0, Number(nextDraft.qty) || 0) < 1) return 'Qty must be at least 1.';
  if (
    nextDraft.status === 'machining_complete' &&
    !/^\d+$/.test(nextDraft.actualProductionQty.trim())
  ) {
    return 'Enter the actual production quantity as a whole number of at least 0.';
  }
  const shipmentScheduleError = validateShipmentScheduleDraft(nextDraft);
  if (shipmentScheduleError) return shipmentScheduleError;
  const shipmentRecordsError = validateShipmentRecordsDraft(nextDraft);
  if (shipmentRecordsError) return shipmentRecordsError;
  if (
    nextDraft.status === 'closed' &&
    existingProductionTasks.some((productionTask) => !productionTask.endedAt)
  ) {
    return 'All production tasks must be ended before closing the job.';
  }
  if (
    nextDraft.status === 'machining_complete' &&
    existingProductionTasks.some((productionTask) => !productionTask.endedAt)
  ) {
    return 'All production tasks must be ended before marking the job as machining complete.';
  }
  return null;
}

function toJobPayload(nextDraft: JobDraft, productionTasks: JobProductionTask[] = []): JobCreate {
  const shipmentSchedule = normalizeShipmentScheduleDraft(nextDraft);
  const shipmentRecords = normalizeShipmentRecordsDraft(nextDraft);

  return {
    customer: nextDraft.customer || '',
    part: nextDraft.part || '',
    qty: Math.max(1, Number(nextDraft.qty) || 1),
    actualProductionQty: nextDraft.actualProductionQty.trim()
      ? Number(nextDraft.actualProductionQty)
      : undefined,
    status: nextDraft.status,
    dueDate: shipmentSchedule[0]?.shipDate || nextDraft.dueDate || undefined,
    startedOn: nextDraft.startedOn || undefined,
    completedOn: nextDraft.status === 'closed' ? nextDraft.completedOn || undefined : undefined,
    materialOrderedOn: nextDraft.materialOrderedOn || undefined,
    materialOnHandOn: nextDraft.materialOnHandOn || undefined,
    customerPo: nextDraft.customerPo.trim() || undefined,
    priority: nextDraft.priority,
    notes: nextDraft.notes.trim() || undefined,
    shipmentSchedule: shipmentSchedule.length ? shipmentSchedule : undefined,
    shipmentRecords: shipmentRecords.length ? shipmentRecords : undefined,
    productionTasks,
  };
}

function normalizedDraftQty(value: string) {
  return Math.max(1, Number(value) || 1);
}

function createSingleShipmentScheduleDraftEntry(
  shipDate = defaultDueDateValue(),
  qty = '1',
  po = '',
): JobShipmentScheduleDraftEntry {
  return {
    shipDate,
    qty: String(Math.max(1, Number(qty) || 1)),
    po,
    lineId: '',
  };
}

function createShipmentRecordDraftEntry(
  shippedAt = currentDateInputValue(),
  qty = String(defaultShipmentRecordQty()),
  po = defaultShipmentRecordPo(),
  lineId = '',
): JobShipmentRecordDraftEntry {
  return {
    id: crypto.randomUUID(),
    shippedAt,
    qty,
    po,
    lineId,
  };
}

function defaultShipmentRecordQty() {
  return remainingShipmentQty.value > 0 ? remainingShipmentQty.value : 1;
}

function defaultShipmentRecordPo() {
  return draft.value.customerPo.trim();
}

// Shipment quantities are whole numbers, so anything else is dropped as it is typed.
function digitsOnly(value: string | null | undefined) {
  return String(value ?? '').replace(/\D+/g, '');
}

function keepDigitsInInput(event: Event) {
  const input = event.target;
  if (!(input instanceof HTMLInputElement)) return;
  const digits = digitsOnly(input.value);
  if (digits !== input.value) input.value = digits;
}

function draftQtyValue(value: string) {
  return Math.max(0, Math.trunc(Number(value) || 0));
}

function narrowLabel(label: string) {
  return smAndDown.value ? label : undefined;
}

// One planned shipment carries the whole job qty. With more than one, each row has its own qty
// and together they have to add up to the job qty.
function plannedShipmentQtyAt(index: number) {
  if (draft.value.shipmentSchedule.length <= 1) return normalizedQty.value;
  return draftQtyValue(draft.value.shipmentSchedule[index]?.qty ?? '');
}

function shipmentScheduleQtyInputValue(index: number) {
  if (draft.value.shipmentSchedule.length <= 1) return String(normalizedQty.value);
  return draft.value.shipmentSchedule[index]?.qty ?? '';
}

const plannedShipmentTotalQty = computed(() =>
  draft.value.shipmentSchedule.reduce((sum, _, index) => sum + plannedShipmentQtyAt(index), 0),
);
const plannedShipmentQtyGap = computed(() => normalizedQty.value - plannedShipmentTotalQty.value);
const plannedShipmentGapMessage = computed(() => {
  const gap = plannedShipmentQtyGap.value;
  const total = plannedShipmentTotalQty.value;
  if (gap > 0) {
    return `The planned rows add up to ${total}, ${gap} short of the job qty (${normalizedQty.value}).`;
  }
  return `The planned rows add up to ${total}, ${-gap} over the job qty (${normalizedQty.value}).`;
});

// Recorded shipments fill the plan. A shipment with a line ID fills the planned row with the same
// line ID first (and the same PO, when both have one); everything else fills rows in plan order.
const shipmentAllocation = computed(() => {
  const schedule = draft.value.shipmentSchedule;
  const plannedQtys = schedule.map((_, index) => plannedShipmentQtyAt(index));
  const shippedQtys = schedule.map(() => 0);
  const recordRows = draft.value.shipmentRecords.map(() => new Set<number>());
  const leftoverQtys = draft.value.shipmentRecords.map((record, recordIndex) => {
    let qty = draftQtyValue(record.qty);
    const lineId = record.lineId.trim();
    const po = record.po.trim();
    if (!lineId) return qty;

    schedule.forEach((entry, index) => {
      if (qty < 1 || entry.lineId.trim() !== lineId) return;
      const entryPo = entry.po.trim();
      if (po && entryPo && po !== entryPo) return;
      const fillQty = Math.min(qty, plannedQtys[index] - shippedQtys[index]);
      if (fillQty < 1) return;
      shippedQtys[index] += fillQty;
      recordRows[recordIndex].add(index);
      qty -= fillQty;
    });
    return qty;
  });

  leftoverQtys.forEach((leftoverQty, recordIndex) => {
    let qty = leftoverQty;
    schedule.forEach((_, index) => {
      const fillQty = Math.min(qty, plannedQtys[index] - shippedQtys[index]);
      if (fillQty < 1) return;
      shippedQtys[index] += fillQty;
      recordRows[recordIndex].add(index);
      qty -= fillQty;
    });
  });

  return {
    shippedQtys,
    recordRows: recordRows.map((rows) => [...rows].sort((left, right) => left - right)),
  };
});

function plannedShipmentShippedQtyAt(index: number) {
  return shipmentAllocation.value.shippedQtys[index] ?? 0;
}

function plannedShipmentRemainingQtyAt(index: number) {
  return Math.max(plannedShipmentQtyAt(index) - plannedShipmentShippedQtyAt(index), 0);
}

function isPlannedShipmentShipped(index: number) {
  const plannedQty = plannedShipmentQtyAt(index);
  return plannedQty > 0 && plannedShipmentShippedQtyAt(index) >= plannedQty;
}

function plannedShipmentStatusLabel(index: number) {
  if (isPlannedShipmentShipped(index)) return 'Shipped';
  const shippedQtyForPlan = plannedShipmentShippedQtyAt(index);
  if (shippedQtyForPlan > 0) return `Partial ${shippedQtyForPlan}/${plannedShipmentQtyAt(index)}`;
  return 'Planned';
}

function plannedShipmentStatusColor(index: number) {
  if (isPlannedShipmentShipped(index)) return 'success';
  if (plannedShipmentShippedQtyAt(index) > 0) return 'warning';
  return 'grey';
}

function shipmentRecordFillsLabel(index: number) {
  const rows = shipmentAllocation.value.recordRows[index] ?? [];
  if (!rows.length) return 'Not in plan';
  return rows.map((row) => `#${row + 1}`).join(', ');
}

// Ship goes in plan order, except on a row with a line ID, which ties the shipment to that row.
function canRecordPlannedShipment(index: number) {
  if (remainingShipmentQty.value < 1) return false;
  if (plannedShipmentRemainingQtyAt(index) < 1) return false;
  if (draft.value.shipmentSchedule[index]?.lineId.trim()) return true;

  for (let currentIndex = 0; currentIndex < index; currentIndex += 1) {
    if (plannedShipmentRemainingQtyAt(currentIndex) > 0) return false;
  }

  return true;
}

function normalizeShipmentScheduleDraft(nextDraft: JobDraft): JobShipmentScheduleEntry[] {
  const schedule = nextDraft.shipmentSchedule
    .map((entry) => ({
      shipDate: entry.shipDate.trim(),
      qty: draftQtyValue(entry.qty),
      po: entry.po.trim() || undefined,
      lineId: entry.lineId.trim() || undefined,
    }))
    .filter((entry) => entry.shipDate);

  if (schedule.length === 1) {
    return [{ ...schedule[0], qty: normalizedDraftQty(nextDraft.qty) }];
  }

  return schedule;
}

function normalizeShipmentRecordsDraft(nextDraft: JobDraft): JobShipmentRecord[] {
  return nextDraft.shipmentRecords.map((entry) => ({
    id: entry.id.trim(),
    shippedAt: entry.shippedAt.trim(),
    qty: draftQtyValue(entry.qty),
    po: entry.po.trim() || undefined,
    lineId: entry.lineId.trim() || undefined,
  }));
}

function splitQtyEvenly(totalQty: number, rowCount: number) {
  const baseQty = Math.floor(totalQty / rowCount);
  const remainder = totalQty % rowCount;
  return Array.from({ length: rowCount }, (_, index) =>
    String(index === rowCount - 1 ? baseQty + remainder : baseQty),
  );
}

function canSplitShipmentScheduleEvenly() {
  return (
    draft.value.shipmentSchedule.length > 1 &&
    normalizedQty.value >= draft.value.shipmentSchedule.length
  );
}

// Dates are YYYY-MM-DD strings, so they compare correctly as text.
const MIN_SHIPMENT_DATE = '2000-01-01';
const MAX_SHIPMENT_DATE = '2099-12-31';
const ADD_ROW_COUNTS = Array.from({ length: 12 }, (_, index) => index + 1);

function shipmentDateRangeError(value: string) {
  if (!value) return '';
  if (value < MIN_SHIPMENT_DATE || value > MAX_SHIPMENT_DATE) {
    return 'Enter a year from 2000 to 2099.';
  }
  return '';
}

// Planned shipments go in date order: each one is on or after the one before it.
function plannedShipmentDateError(schedule: JobShipmentScheduleDraftEntry[], index: number) {
  const shipDate = schedule[index]?.shipDate ?? '';
  const rangeError = shipmentDateRangeError(shipDate);
  if (rangeError) return rangeError;
  const previousDate = schedule[index - 1]?.shipDate ?? '';
  if (shipDate && previousDate && shipDate < previousDate) {
    return `Must be on or after #${index} (${formatRelativeDateLabel(previousDate)}).`;
  }
  return '';
}

function shipmentScheduleDateError(index: number) {
  return plannedShipmentDateError(draft.value.shipmentSchedule, index);
}

function validateShipmentScheduleDraft(nextDraft: JobDraft) {
  if (!nextDraft.shipmentSchedule.length) return null;

  const totalQty = normalizedDraftQty(nextDraft.qty);
  const schedule = nextDraft.shipmentSchedule;

  for (const [index, entry] of schedule.entries()) {
    if (!entry.shipDate.trim()) {
      return `Planned shipment ${index + 1} needs a ship-by date.`;
    }
    const dateError = plannedShipmentDateError(schedule, index);
    if (dateError) return `Planned shipment ${index + 1}: ${dateError}`;
  }

  if (schedule.length === 1) return null;

  let plannedTotal = 0;
  for (const [index, entry] of schedule.entries()) {
    const qty = draftQtyValue(entry.qty);
    if (qty < 1) return `Planned shipment ${index + 1} needs a qty of at least 1.`;
    plannedTotal += qty;
  }

  if (plannedTotal !== totalQty) {
    return `Planned shipments add up to ${plannedTotal}, but the job qty is ${totalQty}.`;
  }

  return null;
}

function validateShipmentRecordsDraft(nextDraft: JobDraft) {
  if (!nextDraft.shipmentRecords.length) return null;

  for (const [index, record] of nextDraft.shipmentRecords.entries()) {
    const dateError = shipmentDateRangeError(record.shippedAt);
    if (dateError) return `Recorded shipment ${index + 1}: ${dateError}`;
  }

  const normalizedRecords = normalizeShipmentRecordsDraft(nextDraft);
  let totalQtyRecorded = 0;

  for (const [index, record] of normalizedRecords.entries()) {
    if (!record.id) {
      return `Recorded shipment ${index + 1} is missing an id.`;
    }
    if (typeof record.shippedAt !== 'string' || !record.shippedAt.trim()) {
      return `Recorded shipment ${index + 1} needs a shipment date.`;
    }
    if (record.qty < 1) {
      return `Recorded shipment ${index + 1} qty must be at least 1.`;
    }

    totalQtyRecorded += record.qty;
    if (totalQtyRecorded > normalizedDraftQty(nextDraft.qty)) {
      return 'Recorded shipments cannot exceed the job quantity.';
    }
  }

  return null;
}

// New rows go at the end with the last row's date and PO. Splitting the single whole-job row
// shares the job qty evenly; otherwise new rows share whatever qty is not planned yet, or start
// blank when it is all planned.
function addShipmentScheduleRows(count: number) {
  const schedule = draft.value.shipmentSchedule;
  const totalQty = normalizedQty.value;
  const lastEntry = schedule.at(-1);
  const shipDate = lastEntry?.shipDate || draft.value.dueDate || defaultDueDateValue();
  const po = lastEntry?.po.trim() || draft.value.customerPo.trim();
  const newRows: JobShipmentScheduleDraftEntry[] = Array.from({ length: count }, () => ({
    shipDate,
    qty: '',
    po,
    lineId: '',
  }));

  let nextSchedule: JobShipmentScheduleDraftEntry[];
  if (schedule.length <= 1) {
    const firstRow = lastEntry ?? { shipDate, qty: '', po, lineId: '' };
    nextSchedule = [{ ...firstRow }, ...newRows];
    if (totalQty >= nextSchedule.length) {
      const qtys = splitQtyEvenly(totalQty, nextSchedule.length);
      nextSchedule = nextSchedule.map((entry, index) => ({ ...entry, qty: qtys[index] }));
    } else {
      nextSchedule[0] = { ...nextSchedule[0], qty: String(totalQty) };
    }
  } else {
    const unplannedQty = totalQty - plannedShipmentTotalQty.value;
    const newQtys = unplannedQty >= count ? splitQtyEvenly(unplannedQty, count) : [];
    nextSchedule = [
      ...schedule,
      ...newRows.map((entry, index) => ({ ...entry, qty: newQtys[index] ?? '' })),
    ];
  }

  draft.value = {
    ...draft.value,
    shipmentSchedule: nextSchedule,
  };
}

function splitShipmentScheduleEvenly() {
  if (!canSplitShipmentScheduleEvenly()) {
    toastError('Qty is too low to evenly distribute across the planned shipment rows.');
    return;
  }

  const qtys = splitQtyEvenly(normalizedQty.value, draft.value.shipmentSchedule.length);
  draft.value = {
    ...draft.value,
    shipmentSchedule: draft.value.shipmentSchedule.map((entry, index) => ({
      ...entry,
      qty: qtys[index],
    })),
  };
}

function canFixPlannedQtyOnLastRow() {
  const lastIndex = draft.value.shipmentSchedule.length - 1;
  if (lastIndex < 1) return false;
  return plannedShipmentQtyAt(lastIndex) + plannedShipmentQtyGap.value >= 1;
}

function fixPlannedQtyOnLastRow() {
  if (!canFixPlannedQtyOnLastRow()) return;
  const lastIndex = draft.value.shipmentSchedule.length - 1;
  updateShipmentScheduleEntry(lastIndex, {
    qty: String(plannedShipmentQtyAt(lastIndex) + plannedShipmentQtyGap.value),
  });
}

function addShipmentRecord(
  qty = String(defaultShipmentRecordQty()),
  shippedAt = currentDateInputValue(),
  po = defaultShipmentRecordPo(),
  lineId = '',
) {
  draft.value = {
    ...draft.value,
    shipmentRecords: [
      ...draft.value.shipmentRecords,
      createShipmentRecordDraftEntry(shippedAt, qty, po, lineId),
    ],
  };
}

function recordPlannedShipment(index: number) {
  if (!canRecordPlannedShipment(index)) return;

  const entry = draft.value.shipmentSchedule[index];
  const qty = Math.min(plannedShipmentRemainingQtyAt(index), remainingShipmentQty.value);
  if (!entry || qty < 1) return;

  addShipmentRecord(
    String(qty),
    currentDateInputValue(),
    entry.po.trim() || defaultShipmentRecordPo(),
    entry.lineId.trim(),
  );
}

function removeShipmentScheduleEntry(index: number) {
  if (draft.value.shipmentSchedule.length === 1) return;

  draft.value = {
    ...draft.value,
    shipmentSchedule: draft.value.shipmentSchedule.filter(
      (_, currentIndex) => currentIndex !== index,
    ),
  };
}

function removeShipmentRecord(index: number) {
  draft.value = {
    ...draft.value,
    shipmentRecords: draft.value.shipmentRecords.filter(
      (_, currentIndex) => currentIndex !== index,
    ),
  };
}

function updateShipmentScheduleEntry(
  index: number,
  changes: Partial<JobShipmentScheduleDraftEntry>,
  draftChanges: Partial<JobDraft> = {},
) {
  draft.value = {
    ...draft.value,
    ...draftChanges,
    shipmentSchedule: draft.value.shipmentSchedule.map((entry, currentIndex) =>
      currentIndex === index ? { ...entry, ...changes } : entry,
    ),
  };
}

// The first planned shipment sets the job's due date and PO.
function updateShipmentScheduleShipDate(index: number, value: string) {
  updateShipmentScheduleEntry(index, { shipDate: value }, index === 0 ? { dueDate: value } : {});
}

function updateShipmentScheduleQty(index: number, value: string) {
  if (draft.value.shipmentSchedule.length === 1) return;
  updateShipmentScheduleEntry(index, { qty: digitsOnly(value) });
}

function updateShipmentSchedulePo(index: number, value: string) {
  updateShipmentScheduleEntry(index, { po: value }, index === 0 ? { customerPo: value } : {});
}

function updateShipmentRecord(index: number, changes: Partial<JobShipmentRecordDraftEntry>) {
  draft.value = {
    ...draft.value,
    shipmentRecords: draft.value.shipmentRecords.map((entry, currentIndex) =>
      currentIndex === index ? { ...entry, ...changes } : entry,
    ),
  };
}

function openJobPart() {
  if (!draft.value.part) return;
  void router.push({ name: 'viewPart', params: { id: draft.value.part } });
}

function formatRelativeDateLabel(value: string) {
  if (!value) return '';
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (match) {
    return `${Number(match[2])}/${Number(match[3])}/${match[1]}`;
  }

  return formatHeaderDate(value);
}

function applyJobStatus(nextDraft: JobDraft, status: JobStatus): JobDraft {
  const updatedDraft: JobDraft = {
    ...nextDraft,
    status,
  };

  if (status === 'in_process' && !updatedDraft.startedOn) {
    updatedDraft.startedOn = currentDateInputValue();
  }

  if (status === 'closed' && !updatedDraft.completedOn) {
    updatedDraft.completedOn = currentDateInputValue();
  }

  if (status !== 'closed') {
    updatedDraft.completedOn = '';
  }

  return updatedDraft;
}

async function syncRouteState() {
  tab.value = selectedRouteTab();
  closeStartTaskDialog();
  endTaskConfirmTaskId.value = null;
  reopenTaskConfirmTaskId.value = null;

  if (isCreateRoute.value) {
    const nextHydrationKey = currentCreateRouteHydrationKey();

    job.value = null;
    if (createRouteHydrationKey.value !== nextHydrationKey) {
      draft.value = createDraftFromRouteQuery();
      createRouteHydrationKey.value = nextHydrationKey;
    }
    loading.value = false;
    return;
  }

  createRouteHydrationKey.value = null;

  const id = typeof route.params.id === 'string' ? route.params.id : '';
  if (!id) {
    await router.replace({ name: 'jobs' });
    return;
  }

  loading.value = true;
  try {
    const loadedJob = await jobsStore.findById(id);
    job.value = loadedJob;
    draft.value = jobToDraft(loadedJob);
  } catch {
    await router.replace({ name: 'jobs' });
  } finally {
    loading.value = false;
  }
}

function selectedRouteTab(): (typeof JOB_TAB_VALUES)[number] {
  const queryValue = Array.isArray(route.query.tab) ? route.query.tab[0] : route.query.tab;
  return isJobTab(queryValue) ? queryValue : 'general';
}

function isJobTab(value: unknown): value is (typeof JOB_TAB_VALUES)[number] {
  return (
    typeof value === 'string' && JOB_TAB_VALUES.includes(value as (typeof JOB_TAB_VALUES)[number])
  );
}

function syncTabToQuery(value: (typeof JOB_TAB_VALUES)[number]) {
  const currentTab = Array.isArray(route.query.tab) ? route.query.tab[0] : route.query.tab;
  const nextQuery = {
    ...route.query,
    ...(value === 'general' ? {} : { tab: value }),
  };

  if (value === 'general') {
    delete nextQuery.tab;
  }

  if (currentTab === nextQuery.tab || (!currentTab && !nextQuery.tab)) {
    return;
  }

  void router.replace({ query: nextQuery });
}

async function fetchMachines() {
  machinesLoading.value = true;
  machinesLoadFailed.value = false;

  try {
    const [{ data: machineData }, machineActivityMap] = await Promise.all([
      statusApi.get<MachineInfo[]>('/machines'),
      fetchMachineActivityMap(),
    ]);
    machines.value = machineData.map((machine) => {
      const activity = machineActivityMap.get(machine.id) ?? null;
      return {
        ...machine,
        hasRunningTask: Boolean(activity),
        runningTaskJobNumber: activity?.jobNumber ?? null,
      };
    });
  } catch {
    machines.value = [];
    machinesLoadFailed.value = true;
    toastError('Unable to load machines.');
  } finally {
    machinesLoading.value = false;
  }
}

async function fetchMachineActivityMap() {
  const { data } = await api.get<MachineJobDashboardResponse>('/jobs/machine-dashboard');
  return new Map<string, MachineDashboardActivity>(
    data.active.map((machine) => [
      machine.machineId,
      {
        machineId: machine.machineId,
        jobNumber: machine.jobNumber ?? null,
      },
    ]),
  );
}

async function saveJob() {
  if (!canSaveJob.value) return;

  if (shouldPromptCloseAfterShipmentSave.value) {
    closeAfterShipmentConfirm.value = true;
    return;
  }

  await persistJob(draft.value);
}

async function persistJob(nextDraft: JobDraft) {
  const errorMessage = validateDraft(nextDraft, job.value?.productionTasks ?? []);
  if (errorMessage) {
    toastError(errorMessage);
    return;
  }

  saving.value = true;
  try {
    const payload = toJobPayload(nextDraft, job.value?.productionTasks ?? []);

    if (isCreateRoute.value) {
      const createdJob = await jobsStore.create(payload);
      job.value = createdJob;
      draft.value = jobToDraft(createdJob);
      await printJobTraveler();
      // await router.replace({ name: 'viewJob', params: { id: createdJob._id } });
      void router.back();
      return;
    }

    if (!job.value) return;
    const updatedJob = await jobsStore.update({
      ...payload,
      _id: job.value._id,
      jobNumber: job.value.jobNumber,
    });
    job.value = updatedJob;
    draft.value = jobToDraft(updatedJob);
    void router.back();
  } finally {
    saving.value = false;
  }
}

function confirmSaveWithOpenJob() {
  closeAfterShipmentConfirm.value = false;
  void persistJob(draft.value);
}

function confirmSaveWithClosedJob() {
  closeAfterShipmentConfirm.value = false;
  void persistJob(applyJobStatus(draft.value, 'closed'));
}

function resetStartTaskMachineSelection() {
  selectedStartTaskMachineIds.value = {
    mill: null,
    lathe: null,
    swiss: null,
  };
}

function updateStartTaskMachineSelection(machineType: MachineType, value: string | null) {
  const nextSelection: Record<MachineType, string | null> = {
    mill: null,
    lathe: null,
    swiss: null,
  };

  nextSelection[machineType] = value;
  selectedStartTaskMachineIds.value = nextSelection;
}

function openStartTaskDialog() {
  if (!canOpenStartTaskDialog.value) return;

  resetStartTaskMachineSelection();
  startTaskDialog.value = true;
}

function closeStartTaskDialog() {
  startTaskDialog.value = false;
  resetStartTaskMachineSelection();
  selectedStartTaskOp.value = null;
  startTaskPartsPerCount.value = 1;
  startTaskPartsFromLast.value = 1;
}

/** A whole number of parts per cycle from 1, or null when the field doesn't hold one. */
function partsPerCountValue(value: string | number | null | undefined): number | null {
  const parts = Number(value);
  return Number.isInteger(parts) && parts >= 1 && parts <= 1000 ? parts : null;
}

function partsPerCountRule(value: string | number | null) {
  return partsPerCountValue(value) !== null || 'A whole number from 1.';
}

/** The task's machine and op, as its card heads it. */
function taskSummary(task: JobProductionTask) {
  const op = task.op ? [formatRoutingOp(task.op), task.operation].filter(Boolean).join(' · ') : '';
  return [task.machineName, op].filter(Boolean).join(': ');
}

async function confirmStartTask() {
  if (!job.value || !selectedStartTaskMachine.value) return;

  const nextTasks = [
    ...productionTasks.value,
    {
      id: crypto.randomUUID(),
      machineId: selectedStartTaskMachine.value.id,
      machineName:
        selectedStartTaskMachine.value.displayName || selectedStartTaskMachine.value.name,
      machineType: selectedStartTaskMachine.value.type,
      ...startTaskOperationFields(),
      startedAt: currentTimestampValue(),
      endedAt: null,
      partsPerCount: partsPerCountValue(startTaskPartsPerCount.value) ?? 1,
    },
  ];
  const nextDraft = applyJobStatus(jobToDraft(job.value), 'in_process');

  productionTaskLoading.value = true;
  try {
    const updatedJob = await jobsStore.update({
      ...toJobPayload(nextDraft, nextTasks),
      _id: job.value._id,
      jobNumber: job.value.jobNumber,
    });
    job.value = updatedJob;
    draft.value = jobToDraft(updatedJob);
    closeStartTaskDialog();
  } finally {
    productionTaskLoading.value = false;
  }
}

function startTaskOperationFields() {
  const operation = startTaskDepartmentOps.value.find(
    (candidate) => candidate.op === selectedStartTaskOp.value,
  );
  return operation ? { op: operation.op, operation: operation.operation || null } : {};
}

function requestEndProductionTask(taskId: string) {
  const task = productionTasks.value.find((currentTask) => currentTask.id === taskId);
  if (!task || task.endedAt || productionTaskLoading.value) return;

  endTaskFinalForJob.value = false;
  endTaskActualProductionQty.value = '';
  endTaskConfirmTaskId.value = taskId;
}

function closeEndTaskDialog() {
  endTaskConfirmTaskId.value = null;
  endTaskFinalForJob.value = false;
  endTaskActualProductionQty.value = '';
}

async function confirmEndProductionTask() {
  if (!job.value || !pendingEndTask.value || !canConfirmEndProductionTask.value) return;

  const endedAt = currentTimestampValue();
  const nextTasks = productionTasks.value.map((task) =>
    task.id === pendingEndTask.value?.id
      ? {
          ...task,
          endedAt,
          ...(task.runs?.length
            ? { runs: task.runs.map((run) => (run.endedAt ? run : { ...run, endedAt })) }
            : {}),
        }
      : task,
  );
  const nextDraft = endTaskFinalForJob.value
    ? {
        ...applyJobStatus(jobToDraft(job.value), 'machining_complete'),
        actualProductionQty: endTaskActualProductionQty.value.trim(),
      }
    : jobToDraft(job.value);

  productionTaskLoading.value = true;
  try {
    const updatedJob = await jobsStore.update({
      ...toJobPayload(nextDraft, nextTasks),
      _id: job.value._id,
      jobNumber: job.value.jobNumber,
    });
    job.value = updatedJob;
    draft.value = jobToDraft(updatedJob);
    closeEndTaskDialog();
  } finally {
    productionTaskLoading.value = false;
  }
}

function requestReopenProductionTask(taskId: string) {
  const task = productionTasks.value.find((currentTask) => currentTask.id === taskId);
  if (!task?.endedAt || productionTaskLoading.value) return;
  if (job.value?.status === 'closed') return;

  reopenTaskConfirmTaskId.value = taskId;
}

function closeReopenTaskDialog() {
  reopenTaskConfirmTaskId.value = null;
}

async function confirmReopenProductionTask() {
  if (!job.value || !pendingReopenTask.value || !canConfirmReopenProductionTask.value) return;

  const nextTasks = productionTasks.value.map((task) =>
    task.id === pendingReopenTask.value?.id
      ? {
          ...task,
          endedAt: null,
          runs: [
            ...(task.runs?.length
              ? task.runs
              : [{ startedAt: task.startedAt, endedAt: task.endedAt }]),
            { startedAt: currentTimestampValue(), endedAt: null },
          ],
        }
      : task,
  );
  const nextDraft = applyJobStatus(jobToDraft(job.value), 'in_process');

  productionTaskLoading.value = true;
  try {
    const updatedJob = await jobsStore.update({
      ...toJobPayload(nextDraft, nextTasks),
      _id: job.value._id,
      jobNumber: job.value.jobNumber,
    });
    job.value = updatedJob;
    draft.value = jobToDraft(updatedJob);
    closeReopenTaskDialog();
  } finally {
    productionTaskLoading.value = false;
  }
}

function requestPartsPerCount(taskId: string) {
  const task = productionTasks.value.find((currentTask) => currentTask.id === taskId);
  if (!task || productionTaskLoading.value) return;

  partsInput.value = task.partsPerCount ?? 1;
  partsTaskId.value = taskId;
}

function closePartsDialog() {
  partsTaskId.value = null;
}

async function confirmPartsPerCount() {
  const parts = partsPerCountValue(partsInput.value);
  if (!job.value || !pendingPartsTask.value || parts === null || !canConfirmPartsPerCount.value) {
    return;
  }

  const nextTasks = productionTasks.value.map((task) =>
    task.id === pendingPartsTask.value?.id ? { ...task, partsPerCount: parts } : task,
  );

  productionTaskLoading.value = true;
  try {
    const updatedJob = await jobsStore.update({
      ...toJobPayload(jobToDraft(job.value), nextTasks),
      _id: job.value._id,
      jobNumber: job.value.jobNumber,
    });
    job.value = updatedJob;
    draft.value = jobToDraft(updatedJob);
    closePartsDialog();
  } finally {
    productionTaskLoading.value = false;
  }
}

async function deleteJob() {
  if (!job.value) return;

  deleting.value = true;
  try {
    await jobsStore.remove(job.value._id);
    deleteConfirm.value = false;
    await router.push({ name: 'jobs' });
  } finally {
    deleting.value = false;
  }
}

function requestPrintJobTraveler() {
  if (!job.value?._id) return;
  if (job.value.status === 'closed') {
    printClosedConfirm.value = true;
    return;
  }

  void printJobTraveler();
}

async function confirmPrintJobTraveler() {
  printClosedConfirm.value = false;
  await printJobTraveler();
}

async function printJobTraveler() {
  if (!job.value?._id) return;

  travelerLoading.value = true;
  try {
    await printer.openJobTraveler(job.value._id);
  } finally {
    travelerLoading.value = false;
  }
}

function priorityColor(priority: JobPriority | undefined) {
  if (priority === 'rush') return 'error';
  if (priority === 'low') return 'grey';
  return 'primary';
}

function statusColor(status: JobStatus) {
  if (status === 'closed') return 'grey';
  if (status === 'machining_complete') return 'info';
  if (status === 'in_process') return 'inProcess';
  return 'success';
}

function statusLabel(status: JobStatus) {
  if (status === 'machining_complete') return 'Machining Complete';
  if (status === 'in_process') return 'In Process';
  if (status === 'closed') return 'Closed';
  return 'Open';
}

function formatHeaderDate(value: string) {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (match) {
    const [, year, month, day] = match;
    return `${Number(month)}/${Number(day)}/${year}`;
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString();
}

function formatTaskDateTime(value: string | Date | null | undefined) {
  if (!value) return '';

  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString();
}

function formatTaskDuration(task: JobProductionTask) {
  const totalMs = calculateTaskBusinessDurationMs(
    task,
    {
      timeZone: 'America/Denver',
    },
    new Date(),
  );

  if (!task.endedAt) return `${formatElapsedDuration(totalMs)} (in progress)`;
  if (!totalMs) return '';

  return formatElapsedDuration(totalMs);
}

function formatElapsedDuration(valueMs: number) {
  const totalMinutes = Math.max(0, Math.round(valueMs / 60000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  if (hours && minutes) return `${hours}h ${minutes}m`;
  if (hours) return `${hours}h`;
  return `${minutes}m`;
}

function machineTypeLabel(machineType: MachineType) {
  if (machineType === 'mill') return 'Mill';
  if (machineType === 'lathe') return 'Lathe';
  return 'Swiss';
}

function machineDisplayName(machine: StartTaskMachineOption) {
  return machine.displayName || machine.name;
}

function machineAvailabilityClass(machine: StartTaskMachineOption) {
  return machine.hasRunningTask
    ? 'machine-option__status-dot--running'
    : 'machine-option__status-dot--available';
}
</script>

<style scoped>
.job-loading {
  min-height: calc(100vh - 88px);
}

.job-container {
  padding-top: 24px;
  padding-bottom: 32px;
}

.shipments-tab {
  display: flex;
  flex-direction: column;
  gap: 24px;
}

.shipment-section {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}

.shipment-section__header {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 16px;
}

.shipment-section__total {
  font-weight: 600;
  white-space: nowrap;
}

.shipment-section__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.shipment-section__empty {
  padding: 8px 0;
}

.shipment-progress-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}

.shipment-progress-card__label {
  font-size: 0.8rem;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: rgba(var(--v-theme-on-surface), 0.6);
}

.shipment-progress-card__value {
  font-size: 1.75rem;
  font-weight: 700;
  line-height: 1.2;
}

.shipment-progress-card__value-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

/* Planned and recorded tables share one column layout so their columns line up. */
.shipment-table {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.shipment-table__head,
.shipment-table__row {
  display: grid;
  grid-template-columns: 2rem minmax(6rem, 1fr) minmax(6rem, 1fr) 10.5rem 6rem 8.5rem 7.5rem;
  align-items: start;
  column-gap: 10px;
}

.shipment-table__head {
  align-items: end;
  padding-bottom: 4px;
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  font-size: 0.8rem;
  font-weight: 600;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}

.shipment-table__index,
.shipment-table__status,
.shipment-table__actions {
  display: flex;
  align-items: center;
  min-height: 40px;
}

.shipment-table__index {
  justify-content: center;
  font-variant-numeric: tabular-nums;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}

.shipment-table__actions {
  justify-content: flex-end;
  gap: 2px;
}

.shipment-table__index-icon {
  display: none;
}

.shipment-table__row--done :deep(.v-field__input) {
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}

.shipment-add-rows {
  padding: 12px;
}

.shipment-add-rows__grid {
  display: grid;
  grid-template-columns: repeat(4, 3rem);
  gap: 6px;
}

.shipment-plan-gap {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.shipment-plan-gap__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

@media (max-width: 959px) {
  .shipment-table__head {
    display: none;
  }

  .shipment-table {
    gap: 12px;
  }

  .shipment-table__row {
    grid-template-columns: 2rem minmax(0, 1fr) minmax(0, 1fr);
    grid-template-areas:
      "index line po"
      "index date qty"
      "index status actions";
    row-gap: 8px;
    padding-bottom: 12px;
    border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  }

  .shipment-table__index {
    grid-area: index;
  }

  .shipment-table__line {
    grid-area: line;
  }

  .shipment-table__po {
    grid-area: po;
  }

  .shipment-table__date {
    grid-area: date;
  }

  .shipment-table__qty {
    grid-area: qty;
  }

  .shipment-table__status {
    grid-area: status;
  }

  .shipment-table__actions {
    grid-area: actions;
  }
}

/* A wide tab puts planned and recorded side by side, so recorded is always in view. */
.shipments-tab {
  container-type: inline-size;
}

@container (min-width: 960px) {
  .shipment-columns {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    align-items: start;
    gap: 12px;
  }

  .shipment-columns .shipment-section {
    min-width: 0;
    padding: 12px;
    border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
    border-radius: 8px;
  }

  /* Recorded keeps a narrow Fills column. Dates get the short year at this width. */
  /* Fixed action widths: each row is its own grid, so an auto column would be empty (0 wide)
     in the header and push every header label out of line with its column. */
  .shipment-columns .shipment-table__head,
  .shipment-columns .shipment-table__row {
    grid-template-columns: 2.25rem minmax(0, 0.8fr) minmax(0, 1fr) 7.5rem 3.75rem 2.75rem 2.25rem;
    column-gap: 6px;
  }

  /* Planned folds its status into the row number, and Ship becomes an icon. */
  .shipment-columns .shipment-table--planned .shipment-table__head,
  .shipment-columns .shipment-table--planned .shipment-table__row {
    grid-template-columns: 2.25rem minmax(0, 0.8fr) minmax(0, 1fr) 7.5rem 3.75rem 4.5rem;
  }

  .shipment-columns .shipment-table--planned .shipment-table__head > span:nth-child(6),
  .shipment-columns .shipment-table--planned .shipment-table__status {
    display: none;
  }

  .shipment-columns .shipment-table__row :deep(.v-field) {
    --v-field-padding-start: 8px;
    --v-field-padding-end: 6px;
  }

  /* Number in a right-aligned slot, check in its own slot after it, so numbers stay lined up
     with or without a check, in both tables. */
  .shipment-columns .shipment-table__index {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 14px;
    column-gap: 2px;
    justify-items: end;
  }

  .shipment-columns .shipment-table__head > span:first-child {
    padding-right: 16px;
    text-align: right;
  }

  .shipment-columns .shipment-table__index-icon {
    display: inline-flex;
  }

  .shipment-columns .shipment-table__ship {
    min-width: 0;
    padding: 0 6px;
  }

  .shipment-columns .shipment-table__ship :deep(.v-btn__content) {
    display: none;
  }

  .shipment-columns .shipment-table__ship :deep(.v-btn__prepend) {
    margin: 0;
  }

  .shipment-columns .shipment-table--recorded .shipment-table__status {
    font-size: 0.75rem;
    line-height: 1.15;
  }
}

/* Room for the full year: widen the date column past the short-date cutoff. */
@container (min-width: 1200px) {
  .shipment-columns .shipment-table__head,
  .shipment-columns .shipment-table__row {
    grid-template-columns: 2.25rem minmax(0, 0.8fr) minmax(0, 1fr) 10.75rem 3.75rem 2.75rem 2.25rem;
  }

  .shipment-columns .shipment-table--planned .shipment-table__head,
  .shipment-columns .shipment-table--planned .shipment-table__row {
    grid-template-columns: 2.25rem minmax(0, 0.8fr) minmax(0, 1fr) 10.75rem 3.75rem 4.5rem;
  }
}

.job-header-grid {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 20px;
}

@media (max-width: 900px) {
  .shipment-progress-grid {
    grid-template-columns: 1fr;
  }

  .shipment-section__header {
    flex-direction: column;
    align-items: flex-start;
  }
}

.job-header-grid__left {
  min-width: 0;
}

.job-header-grid__center {
  min-width: 0;
  text-align: center;
}

.job-header-grid__right {
  display: flex;
  align-items: center;
  gap: 16px;
  justify-content: flex-end;
}

.job-header-grid__chips {
  display: flex;
  align-items: flex-end;
  flex-direction: column;
  gap: 12px;
  justify-content: center;
}

.job-header-grid__chip-row {
  display: flex;
  align-items: center;
  gap: 12px;
  justify-content: flex-end;
  width: 100%;
}

.job-header-grid__title {
  margin: 0;
}

.job-header-grid__part-title {
  font-size: 1.5rem;
  font-weight: 600;
  line-height: 1.2;
}

.job-header-grid__part-subtitle {
  margin-top: 4px;
  font-size: 1rem;
  color: rgba(var(--v-theme-on-surface), 0.6);
}

.job-header__actions {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.production-entry__op {
  margin-left: 8px;
  font-weight: 700;
  color: rgb(var(--v-theme-primary));
}

.production-dialog__details {
  font-weight: 600;
}

.production-tab {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.production-tab__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.production-tab__start-button {
  min-height: 52px;
  font-weight: 700;
}

.production-tab__empty {
  border: 1px dashed rgba(0, 0, 0, 0.18);
  border-radius: 12px;
  padding: 24px;
}

.production-tab__list {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.production-entry__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.production-entry__grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr)) auto;
  gap: 16px;
  align-items: end;
}

.production-entry__label {
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: rgba(var(--v-theme-on-surface), 0.55);
}

.production-entry__value {
  margin-top: 6px;
  font-weight: 600;
}

.production-entry__parts {
  display: flex;
  align-items: center;
  gap: 2px;
}

/* The edit button sits on the value's line without making it taller. */
.production-entry__parts .v-btn {
  margin-block: -8px;
}

/* A box sized for − and + either side of a small number; its hint keeps the dialog width. */
.production-dialog__parts :deep(.v-input__control) {
  max-width: 200px;
}

.production-entry__runs {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.production-entry__action {
  display: flex;
  align-items: end;
  justify-content: flex-end;
}

.shipments-placeholder {
  min-height: 220px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  text-align: center;
}

@media (max-width: 960px) {
  .job-header-grid {
    grid-template-columns: 1fr;
  }

  .job-header-grid__left,
  .job-header-grid__center,
  .job-header-grid__right {
    justify-content: center;
    text-align: center;
  }

  .job-header-grid__right,
  .job-header-grid__chip-row {
    align-items: center;
    justify-content: center;
  }

  .job-header-grid__right {
    flex-direction: column;
  }
  .production-tab__header,
  .production-entry__header {
    align-items: flex-start;
    flex-direction: column;
  }

  .production-entry__grid {
    grid-template-columns: 1fr;
  }

  .production-entry__action {
    justify-content: flex-start;
  }
}

.machine-option__row {
  align-items: center;
  display: flex;
  gap: 8px;
  justify-content: space-between;
  min-width: 0;
  width: 100%;
}

.machine-option__row--selection {
  padding-right: 4px;
}

.machine-option__status-dot {
  border-radius: 999px;
  display: inline-block;
  flex: 0 0 auto;
  height: 14px;
  width: 14px;
}

.machine-option__status-dot--available {
  background-color: #9a9a9a;
}

.machine-option__status-dot--running {
  background-color: rgba(var(--v-theme-success), 0.8);
}
</style>
