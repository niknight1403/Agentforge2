import { createServer } from '../index.js';

const server = createServer();
await new Promise((r) => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
let code = 1;
try {
  const health = await fetch(base + '/health');
  if (!health.ok) throw new Error('health fehlgeschlagen');
  const res = await fetch(base + '/api/ideas', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: 'Video ueber Zeitmanagement' }) });
  const body = await res.json();
  if (res.status !== 201 || !body.idea?.id) throw new Error('Idee nicht angelegt');
  const list = await (await fetch(base + '/api/ideas')).json();
  if (!list.ideas.length) throw new Error('Liste leer');
  console.log('SMOKE OK: Idee', body.idea.id.slice(0, 8), 'insgesamt', list.ideas.length);
  code = 0;
} catch (e) {
  console.error('SMOKE FEHLER:', e.message);
} finally {
  await new Promise((r) => server.close(r));
}
process.exit(code);
