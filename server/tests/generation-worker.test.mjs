import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// WORKSPACE in generation-worker.mjs is a module-level const read once from
// AGENTFORGE_GENERATION_WORKSPACE at import time. The worker import also
// pulls in db.mjs (migrations, reads VF_DB at import), llm.mjs and
// redis.mjs, so the env must be set BEFORE the dynamic import below.
// With the documented runner (`node --import ./server/tests/_env.mjs`),
// _env.mjs already set VF_DB/VF_WORKSPACE and cleared REDIS_URL first;
// setting them here again keeps this file safe when run standalone.
const GEN_WORKSPACE = mkdtempSync(join(tmpdir(), 'vf-gen-worker-'));
process.env.AGENTFORGE_GENERATION_WORKSPACE = GEN_WORKSPACE;
if (!process.env.VF_DB) {
  process.env.VF_DB = join(mkdtempSync(join(tmpdir(), 'vf-gen-worker-db-')), 'test.db');
}
delete process.env.REDIS_URL;

const { db, now } = await import('../db.mjs');
const { inputFrom, cleanupExpiredWorkspaces } = await import('../generation-worker.mjs');

function assertCode(fn, code) {
  assert.throws(fn, (error) => error.code === code && error.message === code);
}

// --- inputFrom ------------------------------------------------------------

test('inputFrom rejects missing or empty prompt', () => {
  assertCode(() => inputFrom({}), 'PROMPT_OR_TASK_ID_MISSING');
  assertCode(() => inputFrom(null), 'PROMPT_OR_TASK_ID_MISSING');
  assertCode(() => inputFrom({ payload: { taskId: 'task-1' } }), 'PROMPT_OR_TASK_ID_MISSING');
  assertCode(() => inputFrom({ payload: { prompt: '   ', taskId: 'task-1' } }), 'PROMPT_OR_TASK_ID_MISSING');
});

test('inputFrom rejects missing task id', () => {
  assertCode(() => inputFrom({ payload: { prompt: 'Build an app' } }), 'PROMPT_OR_TASK_ID_MISSING');
  assertCode(() => inputFrom({ payload: { prompt: 'Build an app', taskId: '' } }), 'PROMPT_OR_TASK_ID_MISSING');
});

test('inputFrom rejects prompts longer than 9000 characters', () => {
  assertCode(
    () => inputFrom({ payload: { prompt: 'x'.repeat(9001), taskId: 'task-1' } }),
    'PROMPT_TOO_LONG',
  );
});

test('inputFrom accepts a prompt of exactly 9000 characters', () => {
  const prompt = 'x'.repeat(9000);
  assert.deepEqual(inputFrom({ payload: { prompt, taskId: 'task-1' } }), {
    prompt,
    taskId: 'task-1',
    projectId: '',
  });
});

test('inputFrom returns prompt, taskId and projectId for a valid payload', () => {
  assert.deepEqual(
    inputFrom({ payload: { prompt: '  Build a demo app  ', taskId: 'task-1', projectId: 'proj-1' } }),
    { prompt: 'Build a demo app', taskId: 'task-1', projectId: 'proj-1' },
  );
});

test('inputFrom supports top-level and aliased input shapes', () => {
  assert.deepEqual(inputFrom({ id: 'task-2', prompt: 'Hello' }), {
    prompt: 'Hello',
    taskId: 'task-2',
    projectId: '',
  });
  assert.deepEqual(inputFrom({ data: { idea: 'An idea', requestId: 'task-3' } }), {
    prompt: 'An idea',
    taskId: 'task-3',
    projectId: '',
  });
});

// --- cleanupExpiredWorkspaces ----------------------------------------------
// Testable without rebuilding the env: WORKSPACE is fixed at import time
// (set above, before importing the worker), so these tests operate on
// subdirectories of that temp workspace and restore DB state themselves.
// The ENOENT path (workspace dir missing entirely) cannot be exercised
// this way because WORKSPACE is an import-time const — see report.

function makeWorkspaceDir(name, { ageDays = 0 } = {}) {
  const dir = join(GEN_WORKSPACE, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'file.txt'), 'content');
  if (ageDays > 0) {
    const old = new Date(Date.now() - ageDays * 24 * 60 * 60 * 1000);
    utimesSync(dir, old, old);
  }
  return dir;
}

function clearJobs() {
  db.prepare('DELETE FROM generation_jobs').run();
}

function insertJob(id, workspace, status) {
  db.prepare(
    'INSERT INTO generation_jobs(id, request_id, project_id, status, workspace, attempts, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?)',
  ).run(id, `req-${id}`, 'proj-1', status, workspace, 1, now(), now());
}

test('cleanupExpiredWorkspaces removes expired dirs and keeps fresh ones', () => {
  clearJobs();
  const expired = makeWorkspaceDir('expired-1', { ageDays: 31 });
  const fresh = makeWorkspaceDir('fresh-1');
  cleanupExpiredWorkspaces();
  assert.equal(existsSync(expired), false);
  assert.equal(existsSync(fresh), true);
});

test('cleanupExpiredWorkspaces keeps expired dirs of RUNNING jobs', () => {
  clearJobs();
  const active = makeWorkspaceDir('active-1', { ageDays: 31 });
  insertJob('job-active', active, 'RUNNING');
  cleanupExpiredWorkspaces();
  assert.equal(existsSync(active), true);
});

test('cleanupExpiredWorkspaces ignores files and tolerates an empty workspace', () => {
  clearJobs();
  writeFileSync(join(GEN_WORKSPACE, 'stray-file.txt'), 'not a directory');
  cleanupExpiredWorkspaces();
  assert.equal(existsSync(join(GEN_WORKSPACE, 'stray-file.txt')), true);
});
