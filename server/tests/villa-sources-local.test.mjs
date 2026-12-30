import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createServer} from 'node:http';
import {attachRepositories,repositories} from '../villa-sources.mjs';
import {nativeOrigin,nativeTags,nativeChat,localChatModel} from '../local-ollama.mjs';

test('private imports are paused, deduplicated and atomic',()=>{
 const db=new DatabaseSync(':memory:');
 db.exec('CREATE TABLE users(id INTEGER PRIMARY KEY);INSERT INTO users VALUES(4);CREATE TABLE villas(id INTEGER PRIMARY KEY,name,idea,status,autonomy,mode,created_at,updated_at)');
 const count=()=>db.prepare('SELECT count(*) n FROM villas').get().n;
 assert.throws(()=>attachRepositories(db,4,()=>{throw Error('agent failed')}));
 assert.equal(count(),0);
 assert.equal(attachRepositories(db,4,()=>{}).created,18);
 assert.equal(attachRepositories(db,4,()=>{}).existing,18);
 assert.equal(db.prepare("SELECT count(*) n FROM villas v JOIN deep_villa_owners o ON o.villa_id=v.id WHERE o.owner_user_id=4 AND v.status='PAUSED' AND autonomy=0").get().n,18);
 assert.equal(attachRepositories(db,4,()=>{},[{...repositories[0],repo:'villaforge-other'}]).conflicts,1);
 assert.equal(count(),18);db.close();
});

test('native API stays on loopback and ignores cloud or embedding entries',async t=>{
 const server=createServer(async(req,res)=>{
  assert.equal(req.headers.authorization,undefined);
  res.setHeader('content-type','application/json');
  if(req.url==='/api/tags')return res.end(JSON.stringify({models:[{name:'embed-x'},{name:'qwen:cloud'},{name:'small:1b'}]}));
  let raw='';for await(const chunk of req)raw+=chunk;
  assert.equal(req.url,'/api/chat');assert.equal(JSON.parse(raw).stream,false);
  res.end(JSON.stringify({model:'small:1b',done:true,message:{content:'protocol test'}}));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>server.close());
 const route={provider:'ollama',base_url:'http://127.0.0.1:'+server.address().port+'/v1'};
 const origin=nativeOrigin(route);
 assert.equal(nativeOrigin({...route,key_env:'KEY'}),null);
 assert.equal(nativeOrigin({...route,base_url:'https://example.org/v1'}),null);
 assert.equal(localChatModel(['rerank','foo-cloud']),undefined);
 const model=await nativeTags(origin);assert.equal(model,'small:1b');
 const r=await nativeChat(origin,{model,messages:[]});assert.equal((await r.json()).choices[0].message.content,'protocol test');
});
