import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pinnedMcpOptions,postMcpProbe} from '../mcp-external-https-probe.mjs';
test('rejects unknown providers and unapproved addresses',()=>{
 assert.throws(()=>pinnedMcpOptions('unknown',['192.0.2.1'],['192.0.2.1']));
 assert.throws(()=>pinnedMcpOptions('deepwiki',['192.0.2.1','192.0.2.2'],['192.0.2.1']));
});
test('pins approved address and rejects different hostname',()=>{
 const {options}=pinnedMcpOptions('deepwiki',['192.0.2.1'],['192.0.2.1']);
 assert.equal(options.rejectUnauthorized,true);
 options.lookup('mcp.deepwiki.com',{all:true},(error,result)=>{
  assert.ifError(error);assert.deepEqual(result,[{address:'192.0.2.1',family:4}]);
 });
 options.lookup('example.org',{},error=>assert.ok(error));
});
test('missing credentials require no DNS or connection',async()=>{
 for(const providerId of ['github','context7']){
  assert.deepEqual(await postMcpProbe({providerId,env:{},payload:{method:'initialize'}}),{status:'disabled',reason:'missing_token'});
 }
});
test('probe rejects tool execution',()=>{
 assert.throws(()=>postMcpProbe({providerId:'deepwiki',payload:{method:'tools/call'}}),/not allowed/);
});

test('malformed credentials are rejected without DNS, HTTP or credential disclosure',async()=>{
 for(const token of ['private\r\nheader','private token','x'.repeat(8193),'private\u2603']){
  const result=await postMcpProbe({providerId:'github',env:{GITHUB_MCP_TOKEN:token},payload:{method:'initialize'}});
  assert.deepEqual(result,{status:'disabled',reason:'invalid_token'});
 }
});
