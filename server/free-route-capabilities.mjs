// Unknown capabilities fail closed. Metadata is not live verification.
export function declaredCapabilities(model){
 return {context_length:Number.isSafeInteger(model?.context_length)&&model.context_length>0?model.context_length:null,
 supports_tools:Array.isArray(model?.supported_parameters)&&model.supported_parameters.includes('tools'),
 supports_vision:Array.isArray(model?.architecture?.input_modalities)&&model.architecture.input_modalities.includes('image')};
}
export function rankVerifiedRoutes(routes,{requiresTools=false,requiresVision=false,minContextLength=0,priorityMode='latency',preferredRouteId='',now=Date.now()}={}){
 if(!['latency','context','balanced'].includes(priorityMode)||!Number.isSafeInteger(minContextLength)||minContextLength<0)throw new TypeError('Invalid routing options');
 const latency=r=>Number.isFinite(r.latency_ms)&&r.latency_ms>=0?r.latency_ms:Infinity;
 const context=r=>Number.isSafeInteger(r.context_length)&&r.context_length>0?r.context_length:0;
 const score=r=>latency(r)-Math.min(context(r)/16384,16)*120;
 return routes.filter(r=>r.status==='healthy'&&r.cost_verified===true&&Number.isFinite(r.verified_until)&&r.verified_until>now&&Number(r.cooldown_until||0)<=now&&(!requiresTools||r.tools_verified===true)&&(!requiresVision||r.vision_verified===true)&&context(r)>=minContextLength).sort((a,b)=>Number(b.route_id===preferredRouteId)-Number(a.route_id===preferredRouteId)||(priorityMode==='context'?context(b)-context(a):priorityMode==='balanced'?score(a)-score(b):0)||latency(a)-latency(b)||String(a.route_id).localeCompare(String(b.route_id)));
}
