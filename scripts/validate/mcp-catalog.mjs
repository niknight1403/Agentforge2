import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
const expected = new Map([
 ['deepwiki',['https://mcp.deepwiki.com/mcp','none',[]]],
 ['github',['https://api.githubcopilot.com/mcp/','bearer',['GITHUB_MCP_TOKEN','GITHUB_TOKEN','GH_TOKEN']]],
 ['context7',['https://mcp.context7.com/mcp','bearer',['CONTEXT7_API_KEY','CONTEXT7_TOKEN']]]
]);
export function validateCatalog(catalog) {
 assert.equal(catalog.version,1);
 assert.deepEqual(Object.keys(catalog).sort(),['providers','version']);
 assert.ok(Array.isArray(catalog.providers));
 assert.equal(catalog.providers.length,expected.size);
 const ids=new Set(), urls=new Set();
 for(const p of catalog.providers){
  assert.deepEqual(Object.keys(p).sort(),['auth','cost','envRefs','id','status','url']);
  assert.ok(expected.has(p.id)&&!ids.has(p.id),'invalid or duplicate provider');
  const [url,auth,refs]=expected.get(p.id);
  assert.equal(p.url,url,'endpoint not allowlisted');
  assert.ok(!urls.has(p.url),'duplicate endpoint');
  assert.equal(p.auth,auth);
  assert.deepEqual(p.envRefs,refs);
  assert.equal(p.status,'pending');
  assert.equal(p.cost,'unverified');
  ids.add(p.id);urls.add(p.url);
 }
 return catalog;
}
export function loadCatalog(){
 return validateCatalog(JSON.parse(readFileSync(new URL('../../catalog/mcp-providers.json',import.meta.url),'utf8')));
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
 console.log('Validated '+loadCatalog().providers.length+' pending MCP providers');
}
