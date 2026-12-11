import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const FULL_SHA=/^[a-f0-9]{40}$/;

/** Bind to the checkout containing this module, not the process working directory
 * or a request/environment-supplied label. An unverified checkout reports null. */
export function detectRuntimeRevision({root=fileURLToPath(new URL('../',import.meta.url)),env=process.env,exec=execFileSync}={}){
 const safeEnv=Object.fromEntries(Object.entries(env).filter(([name])=>!name.startsWith('GIT_')));
 const options={encoding:'utf8',env:safeEnv,timeout:3000,maxBuffer:16384,stdio:['ignore','pipe','ignore']};
 try{
  const args=['-C',root];
  const head=exec('git',[...args,'rev-parse','--verify','HEAD^{commit}'],options).trim();
  if(!FULL_SHA.test(head))return null;
  if(exec('git',[...args,'status','--porcelain=v1','--untracked-files=no','--ignore-submodules=none'],options).trim())return null;
  const confirmed=exec('git',[...args,'rev-parse','--verify','HEAD^{commit}'],options).trim();
  return confirmed===head?head:null;
 }catch{return null;}
}
