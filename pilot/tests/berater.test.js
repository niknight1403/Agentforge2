import test from 'node:test';
import assert from 'node:assert/strict';
import {empfehlung} from '../public/berater.mjs';
import {PLANS} from '../src/db.js';
const plans = Object.entries(PLANS).reverse().map(([key,p]) =>
  ({key,preis:p.price,anfragenProMonat:p.quota,kaufbar:true}));
test('Günstigster geeigneter Tarif an allen Grenzen',()=>{
  for (const [n,key] of [[1,'starter'],[200,'starter'],[201,'pro'],[1000,'pro'],[1001,'business'],[5000,'business']])
    assert.equal(empfehlung(n,plans).key,key);
});
test('Keine Empfehlung ohne kaufbaren Tarif oder bei falscher Menge',()=>{
  for(const n of [0,-1,1.5,NaN,5001]) assert.equal(empfehlung(n,plans),null);
  assert.equal(empfehlung(9,plans.map(p=>({...p,kaufbar:false}))),null);
  assert.equal(empfehlung(9,[]),null);
});
