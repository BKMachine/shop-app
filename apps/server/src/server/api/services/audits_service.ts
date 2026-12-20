import { HttpError } from '@repo/utilities/errors';
import { DEFAULT_BUSINESS_TIME_ZONE } from '@repo/utilities/time';
import { DateTime } from 'luxon';
import Audit from '../../../database/lib/audit/audit_service.js';
import { clampLimit, clampOffset } from '../../../utilities/pagination.js';

// A stock change this large is a data-entry mistake, such as a barcode scanned into the field.
const TOOL_USE_MAX_CHANGE = 10_000;

/**
 * Tool stock taken out and put back by shop day, for the Tooling report. from and to are shop
 * days (YYYY-MM-DD), both included.
 */
async function toolUseByDay(from: string | undefined, to: string | undefined) {
  const day = (value: string | undefined) =>
    value === undefined ? null : DateTime.fromISO(value, { zone: DEFAULT_BUSINESS_TIME_ZONE });
  const fromDay = day(from);
  const toDay = day(to);
  if (!fromDay?.isValid || !toDay?.isValid || fromDay > toDay) {
    throw new HttpError(400, 'from and to must be dates, from no later than to.');
  }

  return Audit.getToolUseByDay({
    from: fromDay.startOf('day').toJSDate(),
    to: toDay.endOf('day').toJSDate(),
    timeZone: DEFAULT_BUSINESS_TIME_ZONE,
    maxChange: TOOL_USE_MAX_CHANGE,
  });
}

/** A page of the Activity feed, 20 at a time unless asked for more (100 at most). */
function activityFeed(query: {
  every: boolean;
  kind?: ActivityKind;
  deviceId?: string;
  search?: string;
  limit?: number;
  offset?: number;
}) {
  return Audit.getActivityFeed({
    ...query,
    search: query.search?.slice(0, 100),
    limit: clampLimit(query.limit, 20, 100),
    offset: clampOffset(query.offset),
  });
}

export default {
  toolUseByDay,
  activityFeed,
};
