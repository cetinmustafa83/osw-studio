import type { ShellEnv, ShellResult } from '../types';

const USAGE = `Usage:
  mcp servers                         list configured MCP servers
  mcp tools <server>                  list a server's tools with their input schemas
  mcp call <server> <tool> ['{"arg":"value"}']   call a tool; arguments are a JSON object (or read from stdin)`;

/** `mcp` — call tools on the MCP servers configured for this instance (OSW_MCP_SERVERS). Server Mode only. */
export async function mcpCommand(env: ShellEnv): Promise<ShellResult> {
  if (typeof window !== 'undefined') {
    return { stdout: '', stderr: 'mcp: only available in Server Mode runs.', exitCode: 1 };
  }
  const { getMcpServers, listMcpTools, callMcpTool } = await import('@/lib/mcp-client/registry');
  const [sub, server, tool, json] = env.args;
  const servers = getMcpServers();

  if (!sub || sub === 'servers') {
    const names = Object.keys(servers);
    if (!names.length) return { stdout: '', stderr: 'mcp: no MCP servers are configured on this instance.', exitCode: 1 };
    return { stdout: names.map(n => `${n}\t${'command' in servers[n] ? 'stdio' : 'http'}`).join('\n') + '\n', stderr: '', exitCode: 0 };
  }

  try {
    if (sub === 'tools') {
      if (!server) return { stdout: '', stderr: USAGE, exitCode: 1 };
      const tools = await listMcpTools(server);
      const out = tools.map(t => `${t.name}${t.description ? ' — ' + t.description.split('\n')[0] : ''}\n  input: ${JSON.stringify(t.inputSchema ?? {})}`).join('\n');
      return { stdout: out + '\n', stderr: '', exitCode: 0 };
    }
    if (sub === 'call') {
      if (!server || !tool) return { stdout: '', stderr: USAGE, exitCode: 1 };
      const raw = (json ?? env.stdin ?? '').trim();
      let args: Record<string, unknown> = {};
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
          args = parsed as Record<string, unknown>;
        } catch {
          return { stdout: '', stderr: 'mcp: arguments must be a JSON object, for example \'{"query":"hello"}\'', exitCode: 1 };
        }
      }
      const r = await callMcpTool(server, tool, args);
      return r.isError
        ? { stdout: '', stderr: `mcp: ${server}.${tool} failed: ${r.text}\n`, exitCode: 1 }
        : { stdout: r.text + '\n', stderr: '', exitCode: 0 };
    }
  } catch (e) {
    return { stdout: '', stderr: `mcp: ${e instanceof Error ? e.message : 'request failed'}\n`, exitCode: 1 };
  }
  return { stdout: '', stderr: USAGE, exitCode: 1 };
}
