/** How long the status app gets to answer. Some of its answers read weeks of machine data. */
const STATUS_TIMEOUT_MS = 60 * 1000;

/**
 * GETs a JSON answer from the cnc-status app's API (machine counts, cycle times, utilization),
 * which STATUS_API_URL points at.
 */
export async function getStatusApi<T>(
  path: string,
  params: Record<string, string | number> = {},
): Promise<T> {
  const baseUrl = process.env.STATUS_API_URL;
  if (!baseUrl) throw new Error('STATUS_API_URL is not set, so the status app can’t be reached.');

  const url = new URL(`api/${path}`, baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));

  const response = await fetch(url, { signal: AbortSignal.timeout(STATUS_TIMEOUT_MS) });
  if (!response.ok) {
    // A request the status app turns down, such as a range too long, says why in `error`.
    const body = (await response.json().catch(() => null)) as { error?: unknown } | null;
    const reason = typeof body?.error === 'string' ? `: ${body.error}` : '';
    throw new Error(`the status app answered ${response.status}${reason}`);
  }
  return (await response.json()) as T;
}

/**
 * The machine time each routing op has taken a count over the last `days` days (1 to 60): ops
 * summed from the tasks that have ended, and each task still running.
 */
export async function getCycleTimes(days: number): Promise<CycleTimes> {
  const body = await getStatusApi<Partial<CycleTimes>>('stats/cycle-times', { days });
  return {
    ops: Array.isArray(body.ops) ? body.ops : [],
    running: Array.isArray(body.running) ? body.running : [],
  };
}
