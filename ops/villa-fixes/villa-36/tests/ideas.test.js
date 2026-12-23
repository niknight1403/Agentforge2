'use strict';
const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

process.env.IDEAS_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ideas-')), 'ideas.json');

const store = require('../lib/store.js');
const { createServer } = require('../index.js');

test('generateIdea erzeugt vollstaendige Idee', () => {
  const idea = store.generateIdea('Instagram Reel ueber Produktivitaet');
  assert.ok(idea.id);
  assert.equal(idea.format, 'video');
  assert.equal(idea.channel, 'instagram');
  assert.equal(idea.outline.length, 4);
});

test('addIdea und listIdeas speichern Idee', () => {
  const idea = store.addIdea(store.generateIdea('Newsletter ueber Fokus'));
  assert.equal(store.listIdeas()[0].id, idea.id);
});

test('removeIdea entfernt Idee', () => {
  const idea = store.addIdea(store.generateIdea('Blogpost ueber Routinen'));
  assert.equal(store.removeIdea(idea.id).id, idea.id);
  assert.equal(store.removeIdea('gibt-es-nicht'), null);
});

test('HTTP: health, Anlegen und Validierung', async () => {
  const server = createServer();
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const health = await fetch(base + '/health').then((r) => r.json());
    assert.equal(health.ok, true);
    const created = await fetch(base + '/api/ideas', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: 'LinkedIn Post ueber Vertrieb' }) });
    assert.equal(created.status, 201);
    const idea = (await created.json()).idea;
    assert.equal(idea.channel, 'linkedin');
    const bad = await fetch(base + '/api/ideas', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: 'x' }) });
    assert.equal(bad.status, 422);
  } finally {
    await new Promise((r) => server.close(r));
  }
});
