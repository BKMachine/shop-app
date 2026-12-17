import { shopRates, type TaskSpan, taskSpans } from '../../../timeseries/partsValue.js';
import Part, { type PartDoc } from '../part/part_model.js';
import Job, { type JobDoc } from './job_model.js';

/** The production tasks that had a machine running between `start` and `stop`, valued. */
async function taskSpansBetween(start: Date, stop: Date): Promise<TaskSpan[]> {
  const jobs = await Job.find(
    {
      productionTasks: {
        $elemMatch: {
          startedAt: { $lt: stop },
          $or: [{ endedAt: null }, { endedAt: { $gte: start } }],
        },
      },
    },
    { jobNumber: 1, part: 1, partNumber: 1, productionTasks: 1 },
  ).lean<JobDoc[]>();
  if (!jobs.length) return [];

  const partIds = [...new Set(jobs.map((job) => job.part?.toString()).filter(Boolean))];
  const parts = await Part.find(
    { _id: { $in: partIds } },
    { part: 1, price: 1, routing: 1, derived: 1 },
  ).lean<PartDoc[]>();
  const unrated = parts.filter((part) => !(Number(part.derived?.shopRate) > 0));
  const assemblies = unrated.length
    ? await Part.find(
        { 'subComponentIds.partId': { $in: unrated.map((part) => part._id) } },
        { subComponentIds: 1, derived: 1 },
      )
        .sort({ _id: 1 })
        .lean<PartDoc[]>()
    : [];

  return taskSpans(
    jobs,
    new Map(parts.map((part) => [part._id.toString(), part])),
    shopRates(parts, assemblies),
  );
}

export default { taskSpansBetween };
