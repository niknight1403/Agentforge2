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

import {listExternalMcpProviderStatus} from '../mcp-external-provider-status.mjs';
test('missing credentials disable authenticated providers without blocking discovery status',()=>{
 const status=listExternalMcpProviderStatus({});
 assert.equal(status.find(p=>p.id==='github').reason,'missing_token');
 assert.equal(status.find(p=>p.id==='context7').reason,'missing_token');
 assert.equal(status.find(p=>p.id==='deepwiki').reason,'pending_verification');
});
test('credential fallback is ordered and never exposes credential values',()=>{
 const status=listExternalMcpProviderStatus({GITHUB_MCP_TOKEN:' ',GITHUB_TOKEN:'fixture-value',GH_TOKEN:'other',CONTEXT7_TOKEN:'fixture-value'});
 assert.equal(status.find(p=>p.id==='github').credentialEnv,'GITHUB_TOKEN');
 assert.equal(status.find(p=>p.id==='context7').credentialEnv,'CONTEXT7_TOKEN');
 assert.ok(status.every(p=>p.status==='disabled'));
 assert.ok(!JSON.stringify(status).includes('fixture-value'));
});

import {checkExternalMcpProviders} from '../mcp-external-provider-status.mjs';
test('provider checks isolate failures and skip missing credentials',async()=>{
 const calls=[];
 const result=await checkExternalMcpProviders({env:{CONTEXT7_TOKEN:'fixture'},approvedAddresses:{deepwiki:['192.0.2.1'],context7:['192.0.2.2']},resolveAddresses:async host=>[host==='mcp.deepwiki.com'?'192.0.2.1':'192.0.2.2'],probe:async ({providerId})=>{calls.push(providerId);if(providerId==='deepwiki')throw new Error('fixture');return {status:'verified_discovery'};}});
 assert.equal(result.find(p=>p.id==='deepwiki').reason,'probe_failed');
 assert.equal(result.find(p=>p.id==='github').reason,'missing_token');
 assert.equal(result.find(p=>p.id==='context7').reason,'pending_cost_and_tool_approval');
 assert.deepEqual(calls.sort(),['context7','deepwiki']);
 assert.ok(result.every(p=>p.status==='disabled'));
});
test('missing address approval prevents network discovery',async()=>{
 const result=await checkExternalMcpProviders({env:{},resolveAddresses:()=>assert.fail('unexpected DNS'),probe:()=>assert.fail('unexpected probe')});
 assert.equal(result.find(p=>p.id==='deepwiki').reason,'missing_address_approval');
});
