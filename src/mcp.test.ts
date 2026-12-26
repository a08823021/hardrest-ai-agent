import { describe, expect, it } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { McpManager, sanitizeMcpServers } from './mcp.js';
import { HardrestAgent } from './agent.js';

const FAKE_SERVER = `
let buffer = '';
process.stdin.setEncoding('utf-8');
process.stdin.on('data', (chunk) => {
  buffer += chunk;
  let index;
  while ((index = buffer.indexOf('\\n')) >= 0) {
    const line = buffer.slice(0, index);
    buffer = buffer.slice(index + 1);
    if (!line.trim()) continue;
    const msg = JSON.parse(line);
    if (msg.id === undefined) continue;
    let result = {};
    if (msg.method === 'initialize') result = { protocolVersion: '2024-11-05', capabilities: {} };
    if (msg.method === 'tools/list') result = { tools: [{
      name: 'echo',
      description: 'Echo text back',
      inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] }
    }]};
    if (msg.method === 'tools/call') result = { content: [{ type: 'text', text: 'echo:' + msg.params.arguments.text }] };
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }) + '\\n');
  }
});
`;

function fakeServerPath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hardrest-mcp-'));
  const file = path.join(dir, 'server.mjs');
  fs.writeFileSync(file, FAKE_SERVER);
  return file;
}

describe('mcp', () => {
  it('sanitizes server config', () => {
    const out = sanitizeMcpServers({
      good: { command: 'node', args: ['s.mjs', 42], env: { A: 'b', C: 1 } },
      'bad name!': { command: 'node' },
      empty: { command: '' },
      junk: 'nope'
    });
    expect(Object.keys(out)).toEqual(['good']);
    expect(out.good.args).toEqual(['s.mjs']);
    expect(out.good.env).toEqual({ A: 'b' });
  });

  it('connects, lists tools, and calls a tool', async () => {
    const manager = new McpManager({
      fake: { command: process.execPath, args: [fakeServerPath()] }
    });
    const tools = await manager.connectAll();
    expect(tools.map((t) => t.namespacedName)).toEqual(['mcp__fake__echo']);
    const out = await manager.callTool('mcp__fake__echo', { text: 'halo' });
    expect(out).toBe('echo:halo');
    manager.close();
  });

  it('records a connect error instead of throwing', async () => {
    const manager = new McpManager({
      broken: { command: '/nonexistent/hardrest-mcp-server' }
    });
    const tools = await manager.connectAll();
    expect(tools).toEqual([]);
    expect(manager.errors.broken).toBeTruthy();
    manager.close();
  });

  it('agent offers MCP tools and confirms before calling', async () => {
    let confirmed = 0;
    const agent = new HardrestAgent({
      apiKey: 'test',
      mcpServers: { fake: { command: process.execPath, args: [fakeServerPath()] } },
      onConfirm: async () => {
        confirmed++;
        return true;
      }
    });
    let calls = 0;
    (agent as any).runRound = async () => {
      calls++;
      if (calls === 1) {
        return {
          content: '',
          assembledToolCalls: [
            {
              id: 'call-1',
              type: 'function',
              function: {
                name: 'mcp__fake__echo',
                arguments: JSON.stringify({ text: 'halo' })
              }
            }
          ],
          aborted: false
        };
      }
      return { content: 'done', assembledToolCalls: [], aborted: false };
    };
    const out = await agent.chat('use the tool');
    expect(out).toBe('done');
    expect(confirmed).toBe(1);
    const toolMsg = agent.getHistory().find((m: any) => m.role === 'tool');
    expect(toolMsg.content).toBe('echo:halo');
    expect(agent.mcpStatus().tools).toHaveLength(1);
    agent.closeMcp();
  });
});

describe('subagent', () => {
  it('runs the injected runner and returns its summary', async () => {
    const agent = new HardrestAgent({
      apiKey: 'test',
      subagentRunner: async (task) => `summary of: ${task}`
    });
    let calls = 0;
    (agent as any).runRound = async () => {
      calls++;
      if (calls === 1) {
        return {
          content: '',
          assembledToolCalls: [
            {
              id: 'call-1',
              type: 'function',
              function: {
                name: 'spawn_subagent',
                arguments: JSON.stringify({ task: 'read the config' })
              }
            }
          ],
          aborted: false
        };
      }
      return { content: 'done', assembledToolCalls: [], aborted: false };
    };
    await agent.chat('delegate');
    const toolMsg = agent.getHistory().find((m: any) => m.role === 'tool');
    expect(toolMsg.content).toBe('summary of: read the config');
  });

  it('blocks nested subagents at depth 1', async () => {
    const agent = new HardrestAgent({ apiKey: 'test', subagentDepth: 1 });
    const tools = (agent as any).buildTools().map((t: any) => t.function.name);
    expect(tools).not.toContain('spawn_subagent');
    const out = await (agent as any).runSubagent('anything');
    expect(out).toContain('cannot spawn');
  });

  it('offers spawn_subagent at depth 0', () => {
    const agent = new HardrestAgent({ apiKey: 'test' });
    const tools = (agent as any).buildTools().map((t: any) => t.function.name);
    expect(tools).toContain('spawn_subagent');
  });
});
