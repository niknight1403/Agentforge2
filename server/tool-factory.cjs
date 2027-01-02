'use strict';
// Schema-only planning. Existing executable tools must retain their normal runtime gates.
const kinds=Object.freeze({
  git:{toolsmith:['git-check'],agentforge2:['project_run'],gate:'read-only Git check or existing allowlisted project execution; no push'},
  test:{toolsmith:['inventory','json-check'],agentforge2:['project_run'],gate:'declared test scripts are inventory only until actual guarded execution succeeds'},
  file_editor:{toolsmith:[],agentforge2:['project_write','project_patch'],gate:'authorized workspace, path boundary, backup, review'},
  linter:{toolsmith:['inventory','git-check'],agentforge2:['project_run'],gate:'declared lint script and guarded runtime; actual exit-code evidence'},
  docker_builder:{toolsmith:[],agentforge2:['project_run'],gate:'pinned local sandbox image with no pulls/network; Docker build requires independent runtime approval and proof'},
  trigger_gpu_job:{toolsmith:[],agentforge2:[],gate:'verified exact-account zero-cost quota, terms, privacy, bounded runtime, separately approved provisioning'},
  check_free_routes:{toolsmith:['check_free_routes'],agentforge2:['check_free_routes'],gate:'metadata only; never verifies inference or authorizes execution'}
});
function planTool(kind){
  if(typeof kind!=='string'||!Object.hasOwn(kinds,kind))throw Error('Unknown capability ID');
  const entry=kinds[kind];
  return {schemaVersion:1,kind,state:'draft_only',executionPerformed:false,executionAuthorized:false,capabilities:{toolsmith:[...entry.toolsmith],agentforge2:[...entry.agentforge2]},validation:{state:'not_run',requiredGate:entry.gate,criteria:['explicit scope','input and output contract','negative tests','actual execution evidence','review before registration']},developerLoop:{iterationCeiling:15,executionPerformed:false}};
}
function validateDraft(d){
  if(!d||typeof d!=='object'||Array.isArray(d))return false;
  try {return JSON.stringify(d)===JSON.stringify(planTool(d.kind));}catch{return false;}
}
function inventory(){return Object.keys(kinds).map(planTool);}
if(require.main===module){try{const kind=process.argv[2];if(process.argv.length!==3)throw Error('Usage: tool-factory <catalog|capability-id>');console.log(JSON.stringify(kind==='catalog'?inventory():planTool(kind),null,2));}catch(e){console.error(e.message);process.exitCode=1;}}
module.exports={planTool,validateDraft,inventory};
