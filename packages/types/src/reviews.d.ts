// Things the app noticed that may need putting right, waiting for someone to approve or dismiss.

declare global {
  /** What a review is about. More kinds (such as material costs from email) slot in here. */
  type ReviewKind = 'cycle-time';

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

  type ReviewItem = CycleTimeReviewItem;

  interface ReviewRefreshResult {
    created: number;
    updated: number;
    reopened: number;
    resolved: number;
  }
}

export {};
