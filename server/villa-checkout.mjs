import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdir,mkdtemp,rename,rm,lstat} from 'node:fs/promises';
import {join,dirname} from 'node:path';
import {repositories} from './villa-sources.mjs';

const exec=promisify(execFile);
export async function materialize(entry,dest){
 if(!repositories.some(e=>e.repo===entry.repo&&e.sha===entry.sha))throw Error('Unknown source');
 await mkdir(dirname(dest),{recursive:true});
 const temp=await mkdtemp(join(dirname(dest),'.source-'));
 const git=async(...args)=>(await exec('git',['-c','core.hooksPath=/dev/null','-c','protocol.allow=never','-c','protocol.https.allow=always',...args],{
  cwd:temp,timeout:60000,maxBuffer:4*1024*1024,
  env:{PATH:process.env.PATH,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_TERMINAL_PROMPT:'0',LANG:'C'}
 })).stdout;
 try{
  await git('init','--quiet','--template=');
  await git('fetch','--no-tags','--depth=1','https://github.com/niknight1403/'+entry.repo+'.git',entry.sha);
  if((await git('rev-parse','FETCH_HEAD')).trim()!==entry.sha)throw Error('Revision mismatch');
  const files=(await git('ls-tree','-rlz',entry.sha)).split('\0').filter(Boolean);
  let total=0;
  const excluded=[];
  if(!files.length||files.length>20000)throw Error('Invalid tree size');
  for(const line of files){
   if(/^(120000 blob|160000 commit) [a-f0-9]{40} +(?:[0-9]+|-)\t/.test(line)){
    excluded.push(line.slice(line.indexOf('\t')+1));continue;
   }
   const match=/^100(?:644|755) blob [a-f0-9]{40} +([0-9]+)\t(.+)$/u.exec(line);
   if(!match||match[2].split('/').some(s=>!s||/^\.{1,2}$|^\.git$/i.test(s)))throw Error('Unsupported tree entry');
   total+=Number(match[1]);
   if(total>100*1024*1024)throw Error('Source too large');
  }
  if(excluded.length===files.length)throw Error('No regular files');
  await git('read-tree',entry.sha);
  for(let i=0;i<excluded.length;i+=50){
   await git('update-index','--force-remove','--',...excluded.slice(i,i+50));
  }
  await git('checkout-index','--all');
  if(excluded.length)console.log('Excluded links or submodules',entry.repo,excluded.length);
  await rm(join(temp,'.git'),{recursive:true,force:true});
  if(await lstat(dest).catch(e=>{if(e.code!=='ENOENT')throw e;}))throw Error('Existing workspace');
  await rename(temp,dest);
  return files.length-excluded.length;
 }finally{await rm(temp,{recursive:true,force:true});}
}

export async function importTrees(db,ownProjectDir,setSource,log){
 const rows=db.prepare("SELECT s.* FROM villa_sources s JOIN villas v ON v.id=s.villa_id WHERE v.source_path='' AND v.status='PAUSED' AND v.autonomy=0").all();
 for(const row of rows){
  const dest=ownProjectDir(row.villa_id);
  try{
   const count=await materialize({repo:row.repo,sha:row.revision},dest);
   const v=db.prepare('SELECT * FROM villas WHERE id=?').get(row.villa_id);
   if(!v||v.source_path||v.status!=='PAUSED'||v.autonomy)continue;
   setSource(v.id,dest);
   db.prepare("UPDATE villas SET idea=? WHERE id=? AND idea=?").run(v.idea.replace('Verknüpft, kein lokaler Checkout.', 'Quellstand lokal verfügbar.'),v.id,v.idea);
   log('Villa source ready '+row.repo+' files='+count);
  }catch(e){log('Villa source unavailable '+row.repo+' code='+String(e.code||'TREE_REJECTED').slice(0,24));}
 }
}
