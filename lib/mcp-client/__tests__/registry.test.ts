import { describe, it, expect, beforeEach, vi } from 'vitest';

describe('getMcpServers', () => {
  beforeEach(() => { vi.resetModules(); delete process.env.OSW_MCP_SERVERS; });

  it('is empty when unset', async () => {
    const m = await import('../registry');
    expect(m.getMcpServers()).toEqual({});
    expect(m.mcpAvailable()).toBe(false);
  });

  it('keeps valid stdio and http entries, drops bad ones', async () => {
    process.env.OSW_MCP_SERVERS = JSON.stringify({
      ninerouter: { command: 'npx', args: ['-y', 'ninerouter-mcp'] },
      remote: { url: 'https://example.com/mcp' },
      'bad name': { command: 'x' },
      empty: {},
    });
    const m = await import('../registry');
    expect(Object.keys(m.getMcpServers()).sort()).toEqual(['ninerouter', 'remote']);
  });

  it('survives invalid JSON', async () => {
    process.env.OSW_MCP_SERVERS = '{nope';
    const m = await import('../registry');
    expect(m.getMcpServers()).toEqual({});
  });
});
