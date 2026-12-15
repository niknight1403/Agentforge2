import { test } from "node:test";
import assert from "node:assert/strict";
import { readMetrics, readRelay, readProviderDetails, MAX_AGE_MS } from "../app/src/main/assets/model.mjs";

const now = Date.parse("2026-12-08T11:00:00Z");
const at = value => new Date(value).toISOString();
const metrics = time => ({ ok: true, generated_at: at(time), throughput: { processed: 0, failed: 2 } });
const number = (result, id) => result.fields.find(x => x.id === id).value;

test("fresh data is a stamped snapshot, and real zeros remain zero", () => {
  const x = readMetrics(metrics(now - 60_000), now);
  assert.equal(x.state, "fresh");
  assert.equal(x.checkedAt, at(now - 60_000));
  assert.equal(number(x, "processed"), 0);
  assert.equal(number(x, "p95"), null);
});

test("old data remains available only as a stale stamped snapshot", () => {
  const x = readMetrics(metrics(now - MAX_AGE_MS - 1), now);
  assert.equal(x.state, "stale");
  assert.equal(number(x, "failed"), 2);
});

test("a missing or future timestamp cannot produce a displayed measurement", () => {
  for (const raw of [
    { ...metrics(now), generated_at: "unknown" },
    metrics(now + 2 * MAX_AGE_MS),
  ]) {
    const x = readMetrics(raw, now);
    assert.equal(x.state, "unknown");
    assert.equal(number(x, "processed"), null);
  }
});

test("bad payload and network absence produce no visible measurements", () => {
  for (const raw of [null, [], { ok: true, throughput: [] }, { ...metrics(now), ok: false }]) {
    const x = readMetrics(raw, now);
    assert.equal(x.state, "unavailable");
    assert(x.fields.every(f => f.value === null));
  }
});

test("partial and invalid values are never filled with earlier figures or strings", () => {
  const raw = metrics(now);
  raw.throughput = { processed: 4, failed: "2", retrying: -1 };
  raw.latency_ms = { p50_inference: 21.3, p95_inference: Infinity };
  raw.quality = { avg_evaluator_score: 122 };
  const x = readMetrics(raw, now);
  assert.equal(number(x, "processed"), 4);
  assert.equal(number(x, "p50"), 21.3);
  assert.deepEqual(["failed", "retrying", "p95", "score"].map(k => number(x, k)), [null, null, null, null]);
});

test("relay health is independent of metrics and never invented without a checked time", () => {
  const relay = { ok: true, relay: { ok: false }, checked_at: at(now), ok_count: 0 };
  assert.deepEqual(readRelay(relay, now), { state: "fresh", checkedAt: at(now), available: 0, relayOk: false });
  assert.equal(readRelay({ ...relay, checked_at: at(now - MAX_AGE_MS - 1) }, now).state, "stale");
  assert.equal(readRelay({ ...relay, checked_at: null }, now).relayOk, null);
  assert.equal(readRelay({ ...relay, ok_count: "10" }, now).available, null);
  assert.equal(readRelay({ ...relay, ok: false, relay: { ok: true } }, now).relayOk, true);
});

test("provider details preserve probe failures and stale state, not error bodies", () => {
  const raw={ok:true,checked_at:at(now),relay:{ok:true},providers:[
    {provider:"A",model:"m",ok:true,status:200,error:"private body"},
    {provider:"B",model:"n",ok:false,status:429},
    {provider:"C",model:"o",ok:"true",status:900},null,{}
  ]};
  const rows=readProviderDetails(raw,now);
  assert.deepEqual(rows.map(x=>[x.provider,x.ok,x.status]),[["A",true,200],["B",false,429],["C",null,null]]);
  assert.ok(rows.every(x=>x.freshness==="fresh" && !("error" in x)));
  assert.ok(readProviderDetails(raw,now+MAX_AGE_MS+1).every(x=>x.freshness==="stale"));
  assert.deepEqual(readProviderDetails({...raw,checked_at:null},now),[]);
  assert.deepEqual(readProviderDetails({...raw,providers:null},now),[]);
  assert.equal(readProviderDetails({...raw,providers:Array(150).fill(raw.providers[0])},now).length,100);
});
