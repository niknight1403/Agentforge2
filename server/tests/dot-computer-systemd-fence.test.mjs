import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDotComputerSystemdFence} from '../dot-computer-systemd-fence.mjs';

const uid=1000,sessionId='e9f5edf0-90dc-4afb-b357-6a405d007ec8',generation=23;
const invocation='e'.repeat(32),workerId='systemd:'+invocation;
const unit='vf-dot-worker@'+sessionId+'-'+generation+'.service';
const group='/user.slice/user-1000.slice/user@1000.service/app.slice/'+unit;
const state={Id:unit,LoadState:'loaded',ActiveState:'active',SubState:'running',MainPID:'54',ControlPID:'0',
  ControlGroup:group,InvocationID:invocation,Restart:'no',KillMode:'control-group',Delegate:'no',
  FragmentPath:'/etc/systemd/user/vf-dot-worker@.service'};
const masked={...state,LoadState:'masked'};
const stopped={...masked,ActiveState:'inactive',SubState:'dead',MainPID:'0',ControlPID:'0',InvocationID:''};
const target={workerId,sessionId,generation};

function fixture({initial=state,mid=masked,final=stopped,empty=true}={}){
  const calls=[],checks=[],states=[initial,mid,final];
  const fence=createDotComputerSystemdFence({uid,env:{HOME:'/home/worker',XDG_RUNTIME_DIR:'/run/user/1000',UNRELATED:'no'},
    call:async(binary,args,options)=>{
      assert.equal(binary,'/usr/bin/systemctl');
      assert.deepEqual(args.slice(0,2),['--user','--no-pager']);
      assert.equal(args.at(-1),unit);
      assert.equal(options.env.UNRELATED,undefined);
      calls.push(args[2]);
      if(args[2]!=='show')return {stdout:''};
      const next=states.shift();
      return {stdout:Object.entries(next).map(([k,v])=>k+'='+v).join('\n')};
    },
    confirmGroupEmpty:async path=>{checks.push(path);return empty;}
  });
  return {fence,calls,checks};
}

test('masks and stops exactly the trusted unit invocation before accepting an empty cgroup',async()=>{
  const {fence,calls,checks}=fixture();
  assert.deepEqual(await fence(target),{...target,terminated:true});
  assert.deepEqual(calls,['show','mask','show','stop','show']);
  assert.deepEqual(checks,[group]);
});
test('refuses mismatched invocation, delegation, restart policy and malformed session',async()=>{
  for(const initial of [{...state,InvocationID:'f'.repeat(32)},{...state,Delegate:'yes'},
      {...state,Restart:'always'},{...state,ControlGroup:'/user.slice/outside/'+unit}]){
    const {fence,calls}=fixture({initial});
    assert.equal(await fence(target),null);
    assert.deepEqual(calls,['show']);
  }
  const {fence,calls}=fixture();
  assert.equal(await fence({...target,sessionId:'../another.unit'}),null);
  assert.deepEqual(calls,[]);
});
test('failure to mask, a replaced invocation or populated cgroup cannot produce fencing evidence',async()=>{
  const first=fixture({mid:state});
  assert.equal(await first.fence(target),null);
  assert.deepEqual(first.calls,['show','mask','show']);
  const second=fixture({final:{...stopped,InvocationID:'f'.repeat(32)}});
  assert.equal(await second.fence(target),null);
  const third=fixture({empty:false});
  assert.equal(await third.fence(target),null);
  assert.deepEqual(third.checks,[group]);
});
