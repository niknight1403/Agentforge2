import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inspectManifest} from '../public/werkzeug-schmiede/manifest.mjs';

test('Werkzeug-Schmiede zeigt Projektname und nur Build-/Testskripte',()=>{
 const manifest=JSON.stringify({name:'tower-demo',scripts:{build:'vite build','build:prod':'vite build --mode production',test:'vitest run','test:unit':'vitest run unit',lint:'eslint .',prepare:'install hook'}});
 assert.deepEqual(inspectManifest(manifest,'Auswahl'),{
  project:'tower-demo',
  scripts:{build:'vite build','build:prod':'vite build --mode production',test:'vitest run','test:unit':'vitest run unit'}
 });
});

test('Werkzeug-Schmiede verwendet bei fehlendem Namen den sicheren Fallback',()=>{
 assert.deepEqual(inspectManifest(JSON.stringify({scripts:{}}),'Projekt'),{project:'Projekt',scripts:{}});
});

test('Werkzeug-Schmiede verwirft ungültiges JSON und ungültige Manifestformen',()=>{
 for(const value of ['not-json','[]',JSON.stringify({scripts:[]})])assert.throws(()=>inspectManifest(value,'Projekt'));
});
