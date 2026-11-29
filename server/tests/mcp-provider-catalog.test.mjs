import {test} from 'node:test';
import assert from 'node:assert/strict';
import {loadCatalog,validateCatalog} from '../../scripts/validate/mcp-catalog.mjs';
test('external MCP catalog validates',()=>assert.equal(loadCatalog().providers.length,3));
for(const [name,mutate] of [
 ['HTTP',p=>p[0].url='http://mcp.deepwiki.com/mcp'],
 ['foreign host',p=>p[0].url='https://example.org/mcp'],
 ['duplicate ID',p=>p[1].id=p[0].id],
 ['duplicate endpoint',p=>p[1].url=p[0].url],
 ['invalid auth',p=>p[0].auth='oauth2'],
 ['literal credential',p=>p[1].envRefs=['not-an-env-reference']],
 ['unexpected secret field',p=>p[1].token='fixture'],
 ['premature activation',p=>p[0].status='active']
])test('catalog rejects '+name,()=>{const c=loadCatalog();mutate(c.providers);assert.throws(()=>validateCatalog(c));});
