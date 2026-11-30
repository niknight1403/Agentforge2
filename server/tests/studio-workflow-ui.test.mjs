import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

test('Studio workflow shows real task states, escapes task content and retries failed tasks', async () => {
  const nodes = new Map();
  const buttons = [];
  const node = (selector) => {
    if (!nodes.has(selector)) nodes.set(selector, {
      textContent: '', innerHTML: '', value: '', dataset: {}, style: {}, checked: true,
      addEventListener() {}, showModal() {}, removeAttribute() {}, focus() {},
      querySelectorAll(q) { return q === '[data-task]' ? buttons : []; }
    });
    return nodes.get(selector);
  };
  const retry = { dataset: { task: '7' }, disabled: false };
  buttons.push(retry);
  const calls = [];
  const api = async (path, options) => {
    calls.push({ path, options });
    if (path === '/api/studio/villas/12') return { villa: { name: 'Projekt' }, maturity: { score: 0, verified: false, planScore: 0, blockers: [] }, nextSteps: [], design: null, preview: { type: 'none', hint: 'Keine Vorschau' } };
    if (path === '/api/villas/12/delivery-evidence') return { verified: true, downloadAvailable: true, artifact: { name: 'produkt.apk', url: '/api/villas/12/build/download' } };
    if (path === '/api/villas/12') return { taskCounts: { failed: 1 }, tasks: [{ id: 7, title: '<script>', status: 'FAILED', result: 'Ein Fehler' }] };
    if (path === '/api/villas/12/tasks/7/retry') return { ok: true };
    throw Error(`unexpected ${path}`);
  };
  const ctx = { document: { querySelector: node }, currentVilla: { villa: { id: 12 } }, api, setInterval: () => 1, clearInterval() {}, fetch() {}, Date, Number, String, Array, Error };
  runInNewContext(readFileSync(new URL('../public/studio.js', import.meta.url), 'utf8'), ctx);
  await node('#studioOpenBtn').onclick();
  assert.match(node('#studioWorkflowSummary').textContent, /Fehler: 1/);
  assert.equal(node('#studioDownload').hidden, false);
  assert.match(node('#studioDownloadHint').textContent, /produkt.apk/);
  assert.match(node('#studioWorkflowTasks').innerHTML, /&lt;script&gt;/);
  assert.equal(node('#studioWorkflowTasks').innerHTML.toLowerCase().includes('<script>'), false);
  await retry.onclick();
  assert.ok(calls.some(c => c.path === '/api/villas/12/tasks/7/retry' && c.options.method === 'POST'));
});
