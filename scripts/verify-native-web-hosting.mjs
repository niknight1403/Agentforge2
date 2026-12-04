import assert from 'node:assert/strict';
const base = new URL('https://hub.cybersarah-ki.com/');
async function get(path) {
  const url = new URL(path, base);
  assert.equal(url.origin, base.origin);
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(20000) });
  assert.equal(response.status, 200);
  return response;
}
const entry = await get('/');
const html = await entry.text();
assert.match(html, /VillaForge/i);
const assets = [...new Set([...html.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)=["'](\/(?!\/)[^"']+)["']/gi)].map(m => m[1]))];
assert.ok(assets.length, 'No same-origin assets found');
for (const path of assets) {
  const response = await get(path);
  assert.ok((await response.arrayBuffer()).byteLength > 0);
  assert.doesNotMatch(response.headers.get('content-type') || '', /text\/html/i);
}
const health = await (await get('/api/health')).json();
assert.equal(health.ok, true);
assert.equal(health.version, '1.70.0');
console.log('Native Hub web entry, assets and API health verified:', assets.length);
