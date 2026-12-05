import {refineVillaPrompts} from '../prompt-refinement.mjs';
const args=process.argv.slice(2);
function numberArg(name,fallback,min,max){
 const matches=args.filter(a=>a.startsWith(name+'='));
 if(matches.length>1)throw Error('Duplicate '+name);
 if(!matches.length)return fallback;
 const raw=matches[0].slice(name.length+1);
 if(!/^\d+$/.test(raw))throw Error('Invalid '+name);
 const n=Number(raw);
 if(!Number.isSafeInteger(n)||n<min||n>max)throw Error('Invalid '+name);
 return n;
}
const afterId=numberArg('--after-id',0,0,Number.MAX_SAFE_INTEGER);
const limit=numberArg('--limit',3,1,10);
const report=await refineVillaPrompts({refresh:args.includes('--refresh'),includeInactive:args.includes('--include-inactive'),afterId,limit,signal:AbortSignal.timeout(limit*65000+15000)});
const nextAfterId=report.length?report.at(-1).villaId:afterId;
console.log(JSON.stringify({schemaVersion:1,proposalOnly:true,results:report,nextAfterId,exhausted:report.length<limit}));
if(report.some(v=>v.status!=='proposal_saved'))process.exitCode=1;
