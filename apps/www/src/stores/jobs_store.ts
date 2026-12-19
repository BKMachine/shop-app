import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { getErrorMessage } from '@/lib/errors';
import api from '@/plugins/axios';
import { socket } from '@/plugins/socket';
import { toastError, toastSuccess } from '@/plugins/vue-toast-notification';

function getRelatedEntityId(value: string | { _id: string } | undefined | null) {
  if (!value) return undefined;
  return typeof value === 'string' ? value : value._id;
}

function normalizeDateValue(value: string | Date | null | undefined) {
  if (!value) return undefined;
  if (value instanceof Date) return value.toISOString();
  const trimmedValue = value.trim();
  return trimmedValue || undefined;
}

function normalizeProductionTasksValue(tasks: JobProductionTask[] | undefined) {
  if (!Array.isArray(tasks)) return undefined;

  return tasks.map((task) => ({
    id: task.id,
    machineId: task.machineId,
    machineName: task.machineName,
    machineType: task.machineType,
    ...(task.op ? { op: task.op, operation: task.operation ?? null } : {}),
    startedAt: normalizeDateValue(task.startedAt) ?? new Date(task.startedAt).toISOString(),
    endedAt: normalizeDateValue(task.endedAt),
    ...(task.runs?.length
      ? {
          runs: task.runs.map((run) => ({
            startedAt: normalizeDateValue(run.startedAt) ?? new Date(run.startedAt).toISOString(),
            endedAt: normalizeDateValue(run.endedAt),
          })),
        }
      : {}),
    ...(task.partsPerCount ? { partsPerCount: task.partsPerCount } : {}),
  }));
}

function normalizeShipmentScheduleValue(schedule: JobShipmentScheduleEntry[] | undefined) {
  if (!Array.isArray(schedule) || !schedule.length) return undefined;

  return schedule.map((entry) => ({
    shipDate: normalizeDateValue(entry.shipDate) ?? new Date(entry.shipDate).toISOString(),
    qty: Math.max(1, Number(entry.qty) || 1),
    po: entry.po?.trim() || undefined,
    lineId: entry.lineId?.trim() || undefined,
  }));
}

function normalizeShipmentRecordsValue(records: JobShipmentRecord[] | undefined) {
  if (!Array.isArray(records) || !records.length) return undefined;

  return records.map((record) => ({
    id: record.id,
    shippedAt: normalizeDateValue(record.shippedAt) ?? new Date(record.shippedAt).toISOString(),
    qty: Math.max(1, Number(record.qty) || 1),
    po: record.po?.trim() || undefined,
    lineId: record.lineId?.trim() || undefined,
  }));
}

function toJobCreatePayload(job: Job | JobCreate): JobCreate {
  return {
    customer: getRelatedEntityId(job.customer) ?? '',
    part: getRelatedEntityId(job.part) ?? '',
    qty: Math.max(1, Number(job.qty) || 1),
    actualProductionQty:
      Number.isInteger(job.actualProductionQty) && Number(job.actualProductionQty) >= 0
        ? Number(job.actualProductionQty)
        : undefined,
    status: job.status,
    dueDate: normalizeDateValue(job.dueDate),
    startedOn: normalizeDateValue(job.startedOn),
    completedOn: job.status === 'closed' ? normalizeDateValue(job.completedOn) : undefined,
    materialOrderedOn: normalizeDateValue(job.materialOrderedOn),
    materialOnHandOn: normalizeDateValue(job.materialOnHandOn),
    customerPo: job.customerPo?.trim() || undefined,
    priority: job.priority || 'normal',
    notes: job.notes?.trim() || undefined,
    shipmentSchedule: normalizeShipmentScheduleValue(job.shipmentSchedule),
    shipmentRecords: normalizeShipmentRecordsValue(job.shipmentRecords),
    productionTasks: normalizeProductionTasksValue(job.productionTasks),
  };
}

function toJobUpdatePayload(job: Job | JobUpdate): JobUpdate {
  return {
    ...toJobCreatePayload(job),
    _id: job._id,
    jobNumber: job.jobNumber,
    __v: '__v' in job ? job.__v : undefined,
  };
}

function normalizeQuery(query: JobListQuery): JobListQuery {
  return Object.fromEntries(
    Object.entries(query).filter(
      ([, value]) => value !== '' && value !== undefined && value !== null,
    ),
  ) as JobListQuery;
}

export const useJobsStore = defineStore('jobs', () => {
  const _jobs = ref<Job[]>([]);
  const total = ref(0);
  const totalValue = ref(0);
  const loading = ref(false);
  const limit = ref(50);
  const offset = ref(0);
  const hasMore = ref(false);
  const currentQuery = ref<JobListQuery>({});

  const jobs = computed(() => [..._jobs.value]);

  async function fetch(query: JobListQuery = {}, append = false) {
    const nextQuery = normalizeQuery(query);
    const nextLimit = Math.min(Math.max(Number(nextQuery.limit) || limit.value, 1), 200);
    const nextOffset = append ? _jobs.value.length : Math.max(Number(nextQuery.offset) || 0, 0);
    const requestQuery = {
      ...nextQuery,
      limit: nextLimit,
      offset: nextOffset,
    };

    currentQuery.value = requestQuery;
    loading.value = true;

    try {
      const { data } = await api.get<JobListResponse>('/jobs', {
        params: requestQuery,
      });

      if (append) {
        const existingIds = new Set(_jobs.value.map((job) => job._id));
        _jobs.value = [..._jobs.value, ...data.items.filter((job) => !existingIds.has(job._id))];
      } else {
        _jobs.value = data.items;
      }

      total.value = data.total;
      totalValue.value = data.totalValue;
      limit.value = data.limit;
      offset.value = data.offset;
      hasMore.value = data.hasMore;
    } catch (error) {
      toastError('Failed to load jobs');
      throw error;
    } finally {
      loading.value = false;
    }
  }

  async function refresh() {
    await fetch(currentQuery.value);
  }

  async function fetchNextPage() {
    if (loading.value || !hasMore.value) return;
    await fetch(currentQuery.value, true);
  }

  async function findById(jobId: string) {
    try {
      const { data } = await api.get<Job>(`/jobs/${jobId}`);
      upsertJob(data);
      return data;
    } catch (error) {
      toastError('Failed to load job');
      throw error;
    }
  }

  async function create(job: Job | JobCreate) {
    try {
      const { data } = await api.post<Job>('/jobs', { job: toJobCreatePayload(job) });
      await refresh();
      toastSuccess('Job created');
      return data;
    } catch (error) {
      toastError(getErrorMessage(error, 'Failed to create job'));
      throw error;
    }
  }

  async function update(job: Job | JobUpdate) {
    try {
      const { data } = await api.put<Job>('/jobs', { job: toJobUpdatePayload(job) });
      await refresh();
      toastSuccess('Job updated');
      return data;
    } catch (error) {
      toastError(getErrorMessage(error, 'Failed to update job'));
      throw error;
    }
  }

  async function remove(jobId: string) {
    try {
      await api.delete(`/jobs/${jobId}`);
      removeLocalJob(jobId);
      toastSuccess('Job removed');
    } catch (error) {
      toastError('Failed to remove job');
      throw error;
    }
  }

  function removeLocalJob(jobId: string) {
    const nextJobs = _jobs.value.filter((job) => job._id !== jobId);
    if (nextJobs.length === _jobs.value.length) return;

    _jobs.value = nextJobs;
    total.value = Math.max(total.value - 1, 0);
  }

  function upsertJob(job: Job) {
    const index = _jobs.value.findIndex((candidate) => candidate._id === job._id);
    if (index > -1) {
      _jobs.value[index] = job;
      return;
    }

    _jobs.value.unshift(job);
    total.value += 1;
  }

  socket.on('job', (job: Job) => {
    upsertJob(job);
  });

  socket.on('jobDeleted', (data: { id: string }) => {
    removeLocalJob(data.id);
  });

  return {
    jobs,
    total,
    totalValue,
    loading,
    limit,
    offset,
    hasMore,
    fetch,
    refresh,
    fetchNextPage,
    findById,
    create,
    update,
    remove,
  };
});
