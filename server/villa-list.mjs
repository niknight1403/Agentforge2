import { db } from './db.mjs';
import { estimateTaskEta, MAX_TASK_SAMPLE_MS } from './task-eta.mjs';

const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 100;

export function parseVillaPage(params) {
  if (!params.has('limit') && !params.has('cursor')) return null;
  if (params.getAll('limit').length > 1 || params.getAll('cursor').length > 1 || params.has('offset')) return false;
  const rawLimit = params.get('limit');
  if (rawLimit !== null && (!/^[1-9][0-9]{0,2}$/.test(rawLimit) || Number(rawLimit) > MAX_PAGE_SIZE)) return false;
  const limit = rawLimit === null ? DEFAULT_PAGE_SIZE : Number(rawLimit);
  const rawCursor = params.get('cursor');
  if (rawCursor === null) return { limit, cursor: null };
  const match = /^(0|[1-9][0-9]{0,15})\.([1-9][0-9]{0,15})$/.exec(rawCursor);
  if (!match) return false;
  const createdAt = Number(match[1]);
  const id = Number(match[2]);
  if (!Number.isSafeInteger(createdAt) || !Number.isSafeInteger(id)) return false;
  return { limit, cursor: { createdAt, id } };
}

let statement;
/**
 * One database statement per list request. Page and authorize the Villas
 * before aggregating, never joining task and agent rows to each other.
 */
function villaRows({ ownerId, includeAll, page }) {
  // Prepare lazily: the DeepAgent module owns initialization of the owner table.
  statement ??= db.prepare(`
    WITH selected AS MATERIALIZED (
      SELECT v.* FROM villas v
      LEFT JOIN deep_villa_owners o ON o.villa_id = v.id
      WHERE v.status != 'ARCHIVED' AND (? = 1 OR o.villa_id IS NULL OR COALESCE(o.owner_user_id, 0) = ?)
        AND (? IS NULL OR (v.created_at, v.id) < (?, ?))
      ORDER BY v.created_at DESC, v.id DESC LIMIT ?
    ), measured AS MATERIALIZED (
      SELECT v.*,
        (SELECT json_array(COUNT(*), COALESCE(SUM(t.status = 'DONE'),0),
          COALESCE(SUM(t.status IN ('FAILED','BLOCKED')),0), COALESCE(SUM(t.status IN ('PENDING','READY','RUNNING')),0))
         FROM tasks t WHERE t.villa_id = v.id) AS _counts,
        (SELECT COUNT(*) FROM agents a WHERE a.villa_id = v.id) AS agents_count
      FROM selected v
    )
    SELECT v.*,
      (SELECT json_group_array(title) FROM (
        SELECT t.title FROM tasks t WHERE t.villa_id = v.id AND t.status = 'RUNNING'
        ORDER BY t.updated_at ASC, t.id ASC LIMIT 3
      )) AS _running,
      CASE WHEN json_extract(v._counts, '$[3]') > 0 THEN (SELECT json_group_array(duration_ms) FROM (
        SELECT t.duration_ms FROM tasks t WHERE t.villa_id = v.id AND t.status = 'DONE'
          AND t.duration_ms > 0 AND t.duration_ms <= ?
        ORDER BY t.updated_at DESC, t.id DESC LIMIT 20
      )) END AS _durations
    FROM measured v
    ORDER BY v.created_at DESC, v.id DESC
  `);
  const createdAt = page?.cursor?.createdAt ?? null;
  return statement.all(includeAll ? 1 : 0, ownerId, createdAt, createdAt, page?.cursor?.id ?? null,
    page ? page.limit + 1 : -1, MAX_TASK_SAMPLE_MS);
}

export function listVillas({ ownerId = 0, includeAll = false, page = null, scheduler, isRunning, concurrency }) {
  const rows = villaRows({ ownerId, includeAll, page });
  const queued = new Set([...scheduler.queue, ...scheduler.retrying]);
  const items = (page ? rows.slice(0, page.limit) : rows).map(({ _counts, _running, _durations, agents_count, ...villa }) => {
    const [tasks_total, tasks_done, tasks_failed, openCount] = JSON.parse(_counts);
    return {
      ...villa, tasks_total, tasks_done, tasks_failed, agents_count,
      executing: isRunning(villa.id) ? 1 : 0,
      queued: queued.has(villa.id) ? 1 : 0,
      retry: scheduler.retryDetails[villa.id] || null,
      runningTasks: JSON.parse(_running ?? '[]').map(title => title.slice(0, 60)),
      openCount,
      ...estimateTaskEta(openCount, JSON.parse(_durations ?? '[]'), concurrency)
    };
  });
  const last = items.at(-1);
  return { items, nextCursor: page && rows.length > page.limit ? `${last.created_at}.${last.id}` : null };
}
