import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {render} from './render.mjs';
test('Reproduzierbarer Build',()=>{
  const {title,items}=JSON.parse(readFileSync('list.json','utf8'));
  assert.equal(render(title,items),readFileSync('index.html','utf8'));
});
test('Nutzereingaben bleiben Text',()=>{
  const html=render('<Test>',['</script>']);
  assert.ok(html.includes('&lt;Test&gt;'));
  assert.equal(html.split('</script>').length,2);
});
