import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const catalog = JSON.parse(readFileSync(new URL('../../catalog/mcp-providers.json', import.meta.url), 'utf8'));
assert.equal(catalog.version, 1);
assert.ok(Array.isArray(catalog.providers) && catalog.providers.length);
const ids = new Set();
for (const p of catalog.providers) {
  assert.match(p.id, /^[a-z][a-z0-9-]{1,63}$/);
  assert.ok(!ids.has(p.id), 'duplicate provider');
  ids.add(p.id);
  const u = new URL(p.url);
  assert.equal(u.protocol, 'https:');
  assert.ok(!u.username && !u.password && !u.hash && !u.search && !u.port);
  assert.ok(['mcp.deepwiki.com','api.githubcopilot.com','mcp.context7.com'].includes(u.hostname));
  assert.ok(['none','bearer','oauth2'].includes(p.auth));
  assert.equal(p.status, 'pending');
  assert.equal(p.cost, 'unverified');
}
console.log('Validated '+ids.size+' pending MCP providers');
