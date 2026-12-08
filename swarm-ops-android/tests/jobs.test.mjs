import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchSnapshot, runSnapshotJob } from "../app/src/main/assets/jobs.mjs";

const now = Date.parse("2026-12-08T11:00:00Z");
const at = offset => new Date(now + offset).toISOString();
const metrics = { ok: true, generated_at: at(0), throughput: { processed: 0, failed: 0 } };
const relay = { ok: true, checked_at: at(0), ok_count: 2, relay: { ok: true } };
const make = data => new Response(JSON.stringify(data), { headers: { "content-type": "application/json" } });
const clock = () => now;
const localPaths = ["/data/metrics.json", "/data/providers.json"];

test("real two-source workflow emits running and final step for each constrained GET", async () => {
  const calls = [], events = [];
  const out = await runSnapshotJob("snapshots", {
    now: clock, onStep: step => events.push([step.key, step.state]),
    fetchFn: async (path, options) => {
      calls.push(path);
      assert.equal(options.credentials, "omit");
      assert.equal(options.redirect, "error");
      assert(!options.headers);
      return make(path.includes("metrics") ? metrics : relay);
    },
  });
  assert.equal(out.state, "passed");
  assert.deepEqual(calls, localPaths);
  assert.deepEqual(events, [["metrics", "running"], ["metrics", "passed"], ["relay", "running"], ["relay", "passed"]]);
  assert(out.steps.every(step => step.checkedAt === at(0)));
});

test("rejects unknown tasks and destinations before any network call", async () => {
  let n = 0;
  const fetchFn = async () => { n++; };
  await assert.rejects(runSnapshotJob("toString", { fetchFn }), /nicht freigegeben/);
  assert.deepEqual(await fetchSnapshot("https://example.test", { fetchFn }), { state: "blocked" });
  assert.equal(n, 0);
});

test("relay-only scope and stale or unavailable routes are never green", async () => {
  const calls = [];
  const out = await runSnapshotJob("relay", { now: clock, fetchFn: async path => {
    calls.push(path);
    return make({ ...relay, checked_at: at(-3 * 3600000), ok_count: 0, relay: { ok: false } });
  } });
  assert.deepEqual(calls, [localPaths[1]]);
  assert.equal(out.state, "warning");
  assert.match(out.steps[0].detail, /älter.*Relay.*Keine erfolgreiche Modellroute/);
});

test("one failed step cannot turn green after the other source succeeds", async () => {
  const out = await runSnapshotJob("snapshots", { now: clock,
    fetchFn: async path => path.includes("metrics") ? new Response("", { status: 503 }) : make(relay),
  });
  assert.equal(out.state, "failed");
  assert.match(out.steps[0].detail, /503/);
  assert.equal(out.steps[1].state, "passed");
});

test("malformed JSON, missing fields and raw transport messages aren't promoted or leaked", async () => {
  const bad = await fetchSnapshot(localPaths[0], { fetchFn: async () => new Response("<html>") });
  assert.deepEqual(bad, { state: "invalid-json" });
  const a = await runSnapshotJob("snapshots", { now: clock, fetchFn: async path => {
    if (path.includes("metrics")) return make({ ...metrics, throughput: { processed: 0 } });
    throw new Error("private fixture text");
  } });
  assert.equal(a.state, "failed");
  assert.match(a.steps[0].detail, /Pflichtkennzahlen/);
  assert(!JSON.stringify(a).includes("private fixture text"));
});

test("cancellation during the first fetch prevents the second fetch", async () => {
  const caller = new AbortController();
  const calls = [];
  const out = await runSnapshotJob("snapshots", {
    now: clock, signal: caller.signal,
    fetchFn: async (path, { signal }) => {
      calls.push(path);
      return new Promise((resolve, reject) => {
        signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
        caller.abort();
      });
    },
  });
  assert.deepEqual(calls, [localPaths[0]]);
  assert.equal(out.state, "cancelled");
  assert.equal(out.steps[0].state, "cancelled");
});

test("bounded fetch turns timeouts into explicit status", async () => {
  const result = await fetchSnapshot(localPaths[0], { timeoutMs: 5, fetchFn: async (_, { signal }) =>
    new Promise((resolve, reject) => signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true })),
  });
  assert.deepEqual(result, { state: "timeout" });
});
