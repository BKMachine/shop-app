// Things the app noticed that may need putting right, waiting for someone to approve or dismiss.

declare global {
  /** What a review is about. More kinds (such as material costs from email) slot in here. */
  type ReviewKind = 'cycle-time' | 'device';

  /**
   * Open: waiting. Applied: approved and put into the database. Dismissed: left as it was.
   * Resolved: no longer applies, such as a routing fixed by hand meanwhile.
   */
  type ReviewStatus = 'open' | 'applied' | 'dismissed' | 'resolved';

  /** A job's task whose machine counts a cycle time review was taken from. */
  interface CycleTimeReviewTask {
    job: number;
    /** The task's id within the job. */
    taskId: string;
    machine: string;
    /** Parts each count stood for on the task. */
    partsPerCount: number;
    counts: number;
  }

  /** A routing op whose cycle time doesn't fit, or is missing from, what its machines take a count. */
  interface CycleTimeReviewData {
    partId: string;
    part: string;
    /** The routing op's id, which stays with it through renumbering. */
    routingId: string;
    op: number | null;
    operation: string;
    /** The routing's minutes a part when last checked, or null when it had none. */
    minutes: number | null;
    /** Parts a cycle the tasks were set to (the most counted one's); the times a count are at it. */
    partsPerCount: number;
    fit: 'mismatch' | 'missing';
    /** Counts with a known machine time the times come from. */
    counts: number;
    /** The middle machine time a count, in minutes, and the quarters either side of it. */
    minutesPerCount: number;
    low: number;
    high: number;
    machines: string[];
    jobs: number[];
    firstAt: string;
    lastAt: string;
    /** Parts a count looks to stand for, from how many routing cycles a count takes; 1 if none. */
    suggestedPartsPerCount: number;
    /** The tasks the counts came from. Absent on reviews last checked before tasks were kept. */
    tasks?: CycleTimeReviewTask[];
    /**
     * Counts left out for being on the far side of a change in their task's time, such as the
     * next job's counted on a task ended late.
     */
    leftOut?: number;
  }

  /** Where a task's machine time a count changed for good, partway through it. */
  interface CycleTimeJump {
    /** When the first count after the change ran, as an ISO time. */
    at: string;
    /** The middle machine time a count before and after it, in minutes. */
    before: number;
    after: number;
    countsBefore: number;
    countsAfter: number;
  }

  /** How a routing op's minutes compare with what the machines took. */
  type CycleTimeFit = 'fits' | 'mismatch' | 'missing';

  /** One op's machine times from the tasks that have ended, as the status app gives them. */
  interface OpCycleTimes {
    partId: string;
    part: string;
    routingId: string;
    op: number | null;
    operation: string;
    /** The routing's minutes a part, or null when it has none. */
    minutes: number | null;
    /**
     * Parts a cycle of the tasks with the most counts. The times a count below are at it: each
     * count is taken a part at a time, by its own task's parts a cycle, so tasks set to different
     * ones compare.
     */
    partsPerCount: number;
    fit: CycleTimeFit;
    /** Counts with a known machine time, which the times are taken from. */
    counts: number;
    /** The middle machine time a count, in minutes, and the quarters either side of it. */
    minutesPerCount: number;
    low: number;
    high: number;
    machines: string[];
    jobs: number[];
    /** When the first and last of the counts ran, as ISO times. */
    firstAt: string;
    lastAt: string;
    /** The tasks the counts came from. The status app always sends them; an older one didn't. */
    tasks?: CycleTimeReviewTask[];
    /**
     * Counts left out for being the other side of a jump in their task's time. The status app
     * always sends it; an older one didn't.
     */
    leftOut?: number;
  }

  /** A task still running and its machine time so far, for the main server to warn about. */
  interface RunningTaskCycleTimes {
    job: number;
    taskId: string;
    machine: string;
    partId: string;
    part: string;
    routingId: string;
    op: number | null;
    operation: string;
    /** The routing's minutes a part, or null when it has none. */
    minutes: number | null;
    /** Parts each count stands for on the task; the times a count below are at it. */
    partsPerCount: number;
    fit: CycleTimeFit;
    counts: number;
    minutesPerCount: number;
    low: number;
    high: number;
    firstAt: string;
    lastAt: string;
    /** Where its time changed for good, which is often the next job running on an open task. */
    jump: CycleTimeJump | null;
  }

  /** The status app's `/stats/cycle-times`, which the main server turns into reviews. */
  interface CycleTimes {
    /** Ops summed from the tasks that have ended. */
    ops: OpCycleTimes[];
    /** The tasks still running, one each. */
    running: RunningTaskCycleTimes[];
  }

  /**
   * Why a running task's cycle time looks wrong: its time changed partway (`jump`), as when the
   * next job runs before the task is ended, it is steadily off the routing (`off-routing`), or
   * its op has no routing time to go by (`missing`).
   */
  type CycleTimeWarningKind = 'jump' | 'off-routing' | 'missing';

  /**
   * A running task whose machine time suggests something may be wrong, to put right while it
   * runs. Worked out again at every check, so it goes once it no longer applies, and becomes a
   * review if it still does when the task ends.
   */
  interface CycleTimeWarning {
    kind: CycleTimeWarningKind;
    /** The job and task, which name it. */
    key: string;
    job: number;
    /** The job's id, to link to it; null if the job is gone. */
    jobId: string | null;
    taskId: string;
    machine: string;
    /** The machine's department `_id` and name, for the department filter; null and '' if none. */
    departmentId: string | null;
    department: string;
    partId: string;
    part: string;
    /** The part's picture, or '' if it has none. */
    image: string;
    op: number | null;
    operation: string;
    /** The routing's minutes a part, or null when it has none. */
    minutes: number | null;
    /** Parts each count stands for on the task; the times a count are at it. */
    partsPerCount: number;
    counts: number;
    /** The middle machine time a count so far, in minutes. */
    minutesPerCount: number;
    firstAt: string;
    lastAt: string;
    /** Parts a count looks to stand for, from how many routing cycles a count takes; 1 if none. */
    suggestedPartsPerCount: number;
    jump: CycleTimeJump | null;
  }

  interface ReviewWarnings {
    warnings: CycleTimeWarning[];
    /** When the machines were last checked, or null before the first check. */
    checkedAt: string | null;
  }

  /** Reviews waiting for an answer, and warnings about running tasks. */
  interface ReviewCounts {
    open: number;
    warnings: number;
  }

  /**
   * Why a review was dismissed: `wrong-job` when the machine was counted against the wrong job
   * (a task not ended and started at a changeover, or the schedule not updated), `one-off` when
   * both the machine and the routing are right and that run was just different.
   */
  type ReviewDismissReason = 'wrong-job' | 'one-off';

  /**
   * What a cycle time review put right when applied: the routing's minutes a part, the parts a
   * cycle on the tasks the counts came from, or both. Or why it was dismissed.
   */
  interface CycleTimeResolution {
    minutes?: number;
    partsPerCount?: number;
    reason?: ReviewDismissReason;
  }

  /** The part a review is about, as the review page shows it. */
  interface ReviewPart {
    _id: string;
    part: string;
    revision: string;
    description: string;
    customer: string;
    /** The part's own image, or '' if it has none. */
    img: string;
    price: number;
    /** Dollars an hour after material. */
    shopRate: number;
  }

  interface ReviewItemBase {
    _id: string;
    /** Names what it is about, so it is only ever raised once. */
    key: string;
    status: ReviewStatus;
    /** Where it came from, such as `machine-status`. */
    source: string;
    title: string;
    createdAt: string;
    updatedAt: string;
    /** When its source last raised it with up to date figures. */
    seenAt: string;
    resolvedAt?: string | null;
    resolvedByDisplayName?: string | null;
    /** The part it is about, for a review about a part; null if the part is gone. */
    part?: ReviewPart | null;
  }

  interface CycleTimeReviewItem extends ReviewItemBase {
    kind: 'cycle-time';
    data: CycleTimeReviewData;
    resolution?: CycleTimeResolution | null;
  }

  /** A newly registered device waiting for an admin to let it in. */
  interface DeviceReviewData {
    /** The device's database id. */
    deviceId: string;
    displayName: string;
    deviceType: string;
    ip: string | null;
    userAgent: string | null;
  }

  /** Whether the device was let in (approved) or turned away (blocked). */
  interface DeviceReviewResolution {
    approved: boolean;
    /** The name it was approved under, when the admin gave it a new one. */
    displayName?: string;
  }

  /** Only admins see these: letting a device in is an admin's call. */
  interface DeviceReviewItem extends ReviewItemBase {
    kind: 'device';
    data: DeviceReviewData;
    resolution?: DeviceReviewResolution | null;
  }

  type ReviewItem = CycleTimeReviewItem | DeviceReviewItem;

  interface ReviewRefreshResult {
    created: number;
    updated: number;
    reopened: number;
    resolved: number;
    /** Open reviews taken back, as their op now only has tasks still running. */
    withdrawn: number;
    /** Warnings about running tasks after the check. */
    warnings: number;
  }
}

export {};
