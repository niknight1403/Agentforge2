import {listExternalMcpProviderStatus,checkExternalMcpProviders,readApprovedMcpAddresses} from './mcp-external-provider-status.mjs';
import {
  registerMcpServer,
  listMcpServers,
  getMcpServer,
  listMcpTools,
  setMcpToolPolicy,
  setMcpServerStatus,
  removeMcpServer,
} from './mcp-registry.mjs';
import { createMcpRuntimeSupervisor } from './mcp-runtime-supervisor.mjs';
import { connectMcpPodmanServer } from './mcp-podman-runtime-adapter.mjs';
import { createMcpRootlessProfileProvider } from './mcp-rootless-profile-registry.mjs';
import { createMcpAdminApi } from './mcp-admin-api.mjs';


const profileForServer = createMcpRootlessProfileProvider();

const registry = Object.freeze({
  registerMcpServer,
  listMcpServers,
  getMcpServer,
  listMcpTools,
  setMcpToolPolicy,
  setMcpServerStatus,
  removeMcpServer,
});

export const mcpRuntimeSupervisor = createMcpRuntimeSupervisor({
  connect: ({ serverId }) => {
    // No stdio fallback: every runtime must have an explicit deployment-owned
    // image profile and pass the rootless Podman capability probe.
    const server = getMcpServer(serverId);
    if (!server) {
      const error = new Error('MCP server is not registered');
      error.code = 'MCP_SERVER_NOT_FOUND';
      throw error;
    }
    const profile = profileForServer(serverId);
    return connectMcpPodmanServer({ serverId, profile });
  },
});

// Coalesce concurrent administrator probes and retain only sanitized status.
let externalProbeInFlight;
let externalProbeSnapshot;
let externalProbeAt=0;
function externalStatus(){
 return Date.now()-externalProbeAt<60000&&externalProbeSnapshot
  ? externalProbeSnapshot : listExternalMcpProviderStatus();
}
function refreshExternalStatus(){
 if(externalProbeInFlight) return externalProbeInFlight;
 if(externalProbeSnapshot&&Date.now()-externalProbeAt<60000) return Promise.resolve(externalProbeSnapshot);
 externalProbeInFlight=checkExternalMcpProviders({approvedAddresses:readApprovedMcpAddresses()})
  .then(rows=>{
   externalProbeSnapshot=rows.map(({id,status,reason,discovery})=>({id,status,reason,discovery}));
   externalProbeAt=Date.now();
   return externalProbeSnapshot;
  }).finally(()=>{externalProbeInFlight=undefined;});
 return externalProbeInFlight;
}
export const handleMcpAdminRequest = createMcpAdminApi({
  registry,
  supervisor: mcpRuntimeSupervisor,
  externalProviderStatus: externalStatus,
  externalProviderProbe: refreshExternalStatus,
});
