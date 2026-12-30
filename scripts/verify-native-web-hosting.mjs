import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {VERSION} from '../server/version.mjs';

const base = new URL('https://agentforge2-hub.onrender.com/');
// Explicit local smoke mode for developers. The hosting workflow uses the deployed origin.
if (process.argv[2] === '--loopback') {
  const port = Number(process.argv[3]);
  assert.ok(Number.isInteger(port) && port > 0 && port <= 65535);
  base.href = 'http://127.0.0.1:' + port + '/';
}
async function request(url) {
  for (let attempt=0;;attempt++) {
    try {
      return await fetch(url, {redirect:'error', signal:AbortSignal.timeout(20000)});
    } catch (error) {
      const code=error.cause?.code || error.name;
      if (attempt>=3 || !['EAI_AGAIN','ECONNRESET','ETIMEDOUT','UND_ERR_CONNECT_TIMEOUT','TimeoutError'].includes(code)) throw error;
      console.warn('Transient network error',code,url.origin,'retry',attempt+1);
      await delay(2000 * 2 ** attempt);
    }
  }
}
async function get(path) {
  const url = new URL(path, base);
  assert.equal(url.origin, base.origin);
  const response = await request(url);
  assert.equal(response.status, 200);
  return response;
}
const entry = await get('/');
const html = await entry.text();
assert.match(html, /VillaForge/i);
assert.match(html, /<details\s+id=["']werkzeug-schmiede["']/i, 'Werkzeug-Schmiede deep link missing');
assert.match(html, /<villa-projekt-check\b/i, 'Werkzeug-Schmiede project check missing');
const assets = [...new Set([...html.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)=["'](\/(?!\/)[^"']+)["']/gi)].map(m => m[1]))];
assert.ok(assets.length, 'No same-origin assets found');
for (const path of assets) {
  const response = await get(path);
  assert.ok((await response.arrayBuffer()).byteLength > 0);
  assert.doesNotMatch(response.headers.get('content-type') || '', /text\/html/i);
}
const projectCheck = await (await get('/werkzeug-schmiede/projekt-check.mjs')).text();
assert.match(projectCheck, /import\s+\{\s*inspectManifest\s*\}/, 'Project check must use the manifest inspector');
assert.match(projectCheck, /customElements\.define\(['"]villa-projekt-check['"]/, 'Project check custom element missing');
const manifest = await (await get('/werkzeug-schmiede/manifest.mjs')).text();
assert.match(manifest, /export\s+function\s+inspectManifest/, 'Werkzeug-Schmiede manifest inspector missing');
const standaloneCheck = await (await get('/werkzeug-schmiede/check.html')).text();
assert.match(standaloneCheck, /<villa-projekt-check\b/i, 'Standalone project check page missing');
assert.match(standaloneCheck, /src=["']\/werkzeug-schmiede\/projekt-check\.mjs["']/, 'Standalone page must load the project check module');
const health = await (await get('/api/health')).json();
assert.equal(health.ok, true);
assert.equal(health.version, VERSION);
console.log('Native Hub web entry, assets and API health verified:', base.origin, VERSION, assets.length);
