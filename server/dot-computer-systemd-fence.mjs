import {execFile} from 'node:child_process';
import {readFile,realpath} from 'node:fs/promises';
import {join} from 'node:path';
import {promisify} from 'node:util';

const exec=promisify(execFile);
const sessionPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const workerPattern=/^systemd:([a-f0-9]{32})$/;
const template='/etc/systemd/user/vf-dot-worker@.service';
const props=['Id','LoadState','ActiveState','SubState','MainPID','ControlPID','ControlGroup','InvocationID','Restart','KillMode','Delegate','FragmentPath'];
const fail=()=>null;

function propMap(out){
  const found=Object.create(null);
  for(const line of String(out).trim().split('\n')){
    const eq=line.indexOf('=');
    if(eq<1)continue;
    const name=line.slice(0,eq);
    if(!props.includes(name)||Object.hasOwn(found,name))return null;
    found[name]=line.slice(eq+1);
  }
  return props.every(k=>Object.hasOwn(found,k))?found:null;
}
async function groupIsEmpty(path){
  const full=join('/sys/fs/cgroup',path);
  try{if(await realpath(full)!==full)return false;}
  catch(cause){return cause?.code==='ENOENT';}
  try{
    const text=await readFile(join(full,'cgroup.events'),'utf8');
    return /^populated 0$/m.test(text);
  }catch{return false;}
}

/**
 * Trusted deployment adapter. It can only fence an exact invocation of a
 * dedicated, administrator-installed template in the current user's manager.
 * This module is not installed, enabled or wired to a public endpoint.
 */
export function createDotComputerSystemdFence({
  env=process.env, uid=process.getuid?.(), call=exec, confirmGroupEmpty=groupIsEmpty
}={}) {
  const localEnv={PATH:'/usr/bin:/bin',LANG:'C',HOME:env.HOME||''};
  for(const key of ['XDG_RUNTIME_DIR','DBUS_SESSION_BUS_ADDRESS']){
    if(typeof env[key]==='string'&&env[key].length<1024)localEnv[key]=env[key];
  }
  const ctl=(...args)=>call('/usr/bin/systemctl',['--user','--no-pager',...args],{
    env:localEnv,timeout:10_000,killSignal:'SIGKILL',maxBuffer:32*1024
  });
  const show=async unit=>propMap((await ctl('show','--all',...props.map(k=>'--property='+k),unit)).stdout);
  return async function fence({workerId,sessionId,generation}={}){
    const worker=typeof workerId==='string'?workerPattern.exec(workerId):null;
    if(!Number.isSafeInteger(uid)||uid<1||!worker||typeof sessionId!=='string'||
      !sessionPattern.test(sessionId)||!Number.isSafeInteger(generation)||generation<1)return fail();
    const unit='vf-dot-worker@'+sessionId+'-'+generation+'.service';
    try{
      const before=await show(unit);
      const group=before?.ControlGroup;
      const prefix='/user.slice/user-'+uid+'.slice/user@'+uid+'.service/';
      if(!before||before.Id!==unit||before.LoadState!=='loaded'||before.FragmentPath!==template||
        before.InvocationID!==worker[1]||before.Restart!=='no'||before.KillMode!=='control-group'||before.Delegate!=='no'||
        typeof group!=='string'||!group.startsWith(prefix)||!group.endsWith('/'+unit)||
        !/^\/[A-Za-z0-9_@./-]+$/.test(group.replaceAll('\\x2d','-'))||group.split('/').slice(1).some(part=>!part||part==='.'||part==='..'))
        return fail();
      // The exact generation-specific instance is masked before stopping
      // so no pending restart or second caller can relaunch it.
      await ctl('mask','--runtime',unit);
      const masked=await show(unit);
      if(masked?.Id!==unit||masked.LoadState!=='masked'||masked.InvocationID!==worker[1])
        return fail();
      await ctl('stop',unit);
      const after=await show(unit);
      if(after?.Id!==unit||after.LoadState!=='masked'||!['inactive','failed'].includes(after.ActiveState)||
        after.MainPID!=='0'||after.ControlPID!=='0'||(after.InvocationID&&after.InvocationID!==worker[1])||
        await confirmGroupEmpty(group)!==true)return fail();
      return {workerId,generation,sessionId,terminated:true};
    }catch{return fail();}
  };
}
