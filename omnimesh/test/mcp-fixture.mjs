import readline from 'node:readline';
const input = readline.createInterface({input:process.stdin});
for await (const line of input) {
  const request = JSON.parse(line);
  if (!Object.hasOwn(request,'id')) continue;
  const result = request.method === 'initialize' ?
    { protocolVersion:'2025-11-25',capabilities:{tools:{}},serverInfo:{name:'loopback-fixture',version:'1'} } :
    { content:[{type:'text',text:'Local fixture: '+request.params.arguments.term}] };
  console.log(JSON.stringify({jsonrpc:'2.0',id:request.id,result}));
}
