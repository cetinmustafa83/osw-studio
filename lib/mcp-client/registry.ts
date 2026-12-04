/**
 * Outbound MCP client (server side only).
 *
 * Servers come from the OSW_MCP_SERVERS environment variable, a JSON object keyed by server name:
 *   { "ninerouter": { "command": "npx", "args": ["-y", "ninerouter-mcp"], "env": { "NINEROUTER_URL": "…", "NINEROUTER_KEY": "…" } },
 *     "remote":     { "url": "https://host/mcp", "headers": { "Authorization": "Bearer …" } } }
 * `command` entries start a stdio server; `url` entries use Streamable HTTP. Clients connect on first
 * use and are reused. Nothing here is reachable from the browser: the agent's `mcp` shell command
 * runs it inside a Server Mode run.
 */
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';

export type McpServerSpec =
  | { command: string; args?: string[]; env?: Record<string, string> }
  | { url: string; headers?: Record<string, string> };

export interface McpToolInfo {
  name: string;
  description?: string;
  inputSchema?: unknown;
}

const CONNECT_TIMEOUT_MS = 90_000; // first `npx` start may download the package
const CALL_TIMEOUT_MS = 120_000;
const MAX_OUTPUT_CHARS = 20_000;

let cachedSpecs: Record<string, McpServerSpec> | null = null;
const clients = new Map<string, Promise<Client>>();

/** The configured servers; {} when unset or invalid (a bad value never breaks a run). */
export function getMcpServers(): Record<string, McpServerSpec> {
  if (cachedSpecs) return cachedSpecs;
  const raw = process.env.OSW_MCP_SERVERS;
  const out: Record<string, McpServerSpec> = {};
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      for (const [name, v] of Object.entries(parsed)) {
        if (!/^[a-z0-9][a-z0-9_-]*$/i.test(name) || !v || typeof v !== 'object') continue;
        const spec = v as Record<string, unknown>;
        if (typeof spec.command === 'string') out[name] = spec as McpServerSpec;
        else if (typeof spec.url === 'string') out[name] = spec as McpServerSpec;
      }
    } catch {
      console.error('OSW_MCP_SERVERS is not valid JSON; no MCP servers loaded');
    }
  }
  cachedSpecs = out;
  return out;
}

export function mcpAvailable(): boolean {
  return Object.keys(getMcpServers()).length > 0;
}

function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  let t: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => { t = setTimeout(() => reject(new Error(`${what} timed out after ${ms / 1000}s`)), ms); });
  return Promise.race([p, timeout]).finally(() => clearTimeout(t));
}

async function connect(name: string): Promise<Client> {
  const spec = getMcpServers()[name];
  if (!spec) throw new Error(`Unknown MCP server "${name}". Configured: ${Object.keys(getMcpServers()).join(', ') || 'none'}`);
  const client = new Client({ name: 'osw-studio', version: '1.0.0' });
  if ('command' in spec) {
    // webpackIgnore: the stdio transport needs Node built-ins; this runs only on the server, loaded by Node at runtime
    // rather than bundled (the shell this command lives in is also compiled for the browser).
    const { StdioClientTransport, getDefaultEnvironment } = await import(/* webpackIgnore: true */ '@modelcontextprotocol/client/stdio');
    await withTimeout(client.connect(new StdioClientTransport({
      command: spec.command,
      args: spec.args ?? [],
      env: { ...getDefaultEnvironment(), ...(spec.env ?? {}) },
      stderr: 'ignore',
    })), CONNECT_TIMEOUT_MS, `Connecting to MCP server "${name}"`);
  } else {
    await withTimeout(client.connect(new StreamableHTTPClientTransport(new URL(spec.url), {
      requestInit: spec.headers ? { headers: spec.headers } : undefined,
    })), CONNECT_TIMEOUT_MS, `Connecting to MCP server "${name}"`);
  }
  return client;
}

async function getClient(name: string): Promise<Client> {
  let p = clients.get(name);
  if (!p) {
    p = connect(name);
    clients.set(name, p);
    // A failed connection is not kept, so the next call retries.
    p.catch(() => { if (clients.get(name) === p) clients.delete(name); });
  }
  return p;
}

export async function listMcpTools(name: string): Promise<McpToolInfo[]> {
  const client = await getClient(name);
  const res = await withTimeout(client.listTools(), CALL_TIMEOUT_MS, `Listing tools of "${name}"`);
  return res.tools.map(t => ({ name: t.name, description: t.description, inputSchema: t.inputSchema }));
}

/** Calls a tool and flattens its content blocks to text. Throws on transport errors; tool errors come back as isError. */
export async function callMcpTool(name: string, tool: string, args: Record<string, unknown>): Promise<{ text: string; isError: boolean }> {
  const client = await getClient(name);
  const res = await withTimeout(client.callTool({ name: tool, arguments: args }), CALL_TIMEOUT_MS, `Calling ${name}.${tool}`);
  const content = (res as { content?: Array<Record<string, unknown>> }).content ?? [];
  const parts = content.map(c => {
    if (c.type === 'text') return String(c.text ?? '');
    if (c.type === 'image' || c.type === 'audio') return `[${String(c.type)} ${String(c.mimeType ?? '')}, ${String(c.data ?? '').length} base64 chars omitted]`;
    if (c.type === 'resource_link') return `[resource ${String(c.uri ?? '')}]`;
    return JSON.stringify(c);
  });
  let text = parts.join('\n');
  if (text.length > MAX_OUTPUT_CHARS) text = text.slice(0, MAX_OUTPUT_CHARS) + `\n… (truncated, ${text.length - MAX_OUTPUT_CHARS} more characters)`;
  return { text, isError: (res as { isError?: boolean }).isError === true };
}
