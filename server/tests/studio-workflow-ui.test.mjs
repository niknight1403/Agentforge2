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

test('manual preview works with auto off and hidden documents do not poll', async () => {
  const handlers = new Map(), nodes = new Map(), calls = [], writes = [];
  let tick;
  const node = selector => {
    if (!nodes.has(selector)) nodes.set(selector, {
      dataset: {}, style: {}, checked: false, hidden: true, showModal() {}, querySelectorAll: () => [],
      addEventListener(name, handler) { handlers.set(selector + ':' + name, handler); },
      removeAttribute(name) { if (name === 'src') this.previewSrc = null; },
      set src(value) { this.previewSrc = value; writes.push(value); },
    });
    return nodes.get(selector);
  };
  const doc = { hidden: false, querySelector: node, addEventListener(name, callback) { handlers.set(name, callback); } };
  let version = 'v1';
  const api = async path => {
    calls.push(path);
    if (path === '/api/studio/villas/12') return {
      villa: { name: 'Test' }, maturity: { blockers: [] }, nextSteps: [], preview: { type: 'web' }, revision: version,
    };
    if (path === '/api/studio/villas/12/preview-session') return { available: true, path: '/isolated/session', expiresAt: Date.now() + 600000 };
    if (path === '/api/villas/12' || path === '/api/villas/12/delivery-evidence') return {};
    throw Error(`unexpected ${path}`);
  };
  const ctx = { document: doc, currentVilla: { villa: { id: 12 } }, api,
    setInterval(callback) { tick = callback; return 1; }, clearInterval() {},
    fetch: async () => ({ ok: true }), Date, Number, String, Array, Error };
  runInNewContext(readFileSync(new URL('../public/studio.js', import.meta.url), 'utf8'), ctx);
  await node('#studioOpenBtn').onclick();
  const frame = node('#studioPreview');
  assert.equal(frame.previewSrc, '/isolated/session?revision=v1');
  version = 'v2';
  const before = calls.length;
  tick();
  assert.equal(calls.length, before, 'off mode does not poll');
  await node('#studioRefresh').onclick();
  assert.equal(frame.previewSrc, '/isolated/session?revision=v2');
  await node('#studioRefresh').onclick();
  assert.equal(writes.length, 3, 'manual refresh reloads an unchanged revision');
  doc.hidden = true;
  node('#studioLive').checked = true;
  const beforeHidden = calls.length;
  tick();
  assert.equal(calls.length, beforeHidden, 'background tab does not poll');
  handlers.get('#studioDialog:close')();
  assert.equal(frame.hidden, true);
  assert.equal(frame.previewSrc, null);
});
