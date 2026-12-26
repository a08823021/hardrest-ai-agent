// Minimal MCP client over stdio (JSON-RPC 2.0, newline-delimited).
// Servers come from the user's own config file. A server command runs with
// the user's privileges, so MCP tools always need confirmation in the agent.

import { spawn, type ChildProcess } from 'child_process';

export interface McpServerConfig {
  command: string;
  args?: string[];
  env?: Record<string, string>;
}

export interface McpToolInfo {
  server: string;
  name: string;
  namespacedName: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

const PROTOCOL_VERSION = '2024-11-05';
const REQUEST_TIMEOUT_MS = 15_000;

export function sanitizeMcpServers(value: unknown): Record<string, McpServerConfig> {
  const out: Record<string, McpServerConfig> = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const [name, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!/^[a-zA-Z0-9_-]+$/.test(name)) continue;
    if (!raw || typeof raw !== 'object') continue;
    const cfg = raw as Record<string, unknown>;
    if (typeof cfg.command !== 'string' || !cfg.command.trim()) continue;
    const args = Array.isArray(cfg.args)
      ? cfg.args.filter((a): a is string => typeof a === 'string')
      : [];
    const env: Record<string, string> = {};
    if (cfg.env && typeof cfg.env === 'object' && !Array.isArray(cfg.env)) {
      for (const [k, v] of Object.entries(cfg.env as Record<string, unknown>)) {
        if (typeof v === 'string') env[k] = v;
      }
    }
    out[name] = { command: cfg.command, args, env };
  }
  return out;
}

class McpClient {
  private child: ChildProcess | null = null;
  private buffer = '';
  private nextId = 1;
  private pending = new Map<
    number,
    { resolve: (v: any) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }
  >();

  constructor(
    readonly serverName: string,
    private readonly config: McpServerConfig
  ) {}

  async connect(): Promise<void> {
    this.child = spawn(this.config.command, this.config.args ?? [], {
      env: { ...process.env, ...(this.config.env ?? {}) },
      stdio: ['pipe', 'pipe', 'pipe']
    });
    this.child.stdout?.setEncoding('utf-8');
    this.child.stdout?.on('data', (chunk: string) => this.onData(chunk));
    this.child.on('error', (err) => this.failAll(err));
    this.child.on('exit', () => this.failAll(new Error(`MCP server ${this.serverName} exited`)));
    await this.request('initialize', {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: 'hardrest', version: '0.3.0' }
    });
    this.notify('notifications/initialized', {});
  }

  private onData(chunk: string): void {
    this.buffer += chunk;
    let index: number;
    while ((index = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, index).trim();
      this.buffer = this.buffer.slice(index + 1);
      if (!line) continue;
      let message: any;
      try {
        message = JSON.parse(line);
      } catch {
        continue;
      }
      if (typeof message.id !== 'number') continue;
      const entry = this.pending.get(message.id);
      if (!entry) continue;
      this.pending.delete(message.id);
      clearTimeout(entry.timer);
      if (message.error) {
        entry.reject(new Error(message.error.message || 'MCP error'));
      } else {
        entry.resolve(message.result);
      }
    }
  }

  private failAll(err: Error): void {
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(err);
    }
    this.pending.clear();
  }

  private request(method: string, params: unknown): Promise<any> {
    if (!this.child?.stdin) return Promise.reject(new Error('MCP server not connected'));
    const id = this.nextId++;
    const payload = JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n';
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`MCP ${method} timed out after ${REQUEST_TIMEOUT_MS}ms`));
      }, REQUEST_TIMEOUT_MS);
      this.pending.set(id, { resolve, reject, timer });
      this.child!.stdin!.write(payload);
    });
  }

  private notify(method: string, params: unknown): void {
    this.child?.stdin?.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
  }

  async listTools(): Promise<McpToolInfo[]> {
    const result = await this.request('tools/list', {});
    const tools = Array.isArray(result?.tools) ? result.tools : [];
    return tools
      .filter((tool: any) => typeof tool?.name === 'string')
      .map((tool: any) => ({
        server: this.serverName,
        name: tool.name,
        namespacedName: `mcp__${this.serverName}__${tool.name}`,
        description: typeof tool.description === 'string' ? tool.description : '',
        inputSchema:
          tool.inputSchema && typeof tool.inputSchema === 'object'
            ? tool.inputSchema
            : { type: 'object', properties: {} }
      }));
  }

  async callTool(name: string, args: unknown): Promise<string> {
    const result = await this.request('tools/call', { name, arguments: args ?? {} });
    const content = Array.isArray(result?.content) ? result.content : [];
    const text = content
      .map((part: any) => (typeof part?.text === 'string' ? part.text : JSON.stringify(part)))
      .join('\n');
    if (result?.isError) return `Error: ${text || 'MCP tool failed'}`;
    return text || JSON.stringify(result ?? {});
  }

  close(): void {
    this.failAll(new Error('MCP client closed'));
    this.child?.kill();
    this.child = null;
  }
}

export class McpManager {
  private clients = new Map<string, McpClient>();
  private tools: McpToolInfo[] = [];
  readonly errors: Record<string, string> = {};

  constructor(private readonly servers: Record<string, McpServerConfig>) {}

  async connectAll(): Promise<McpToolInfo[]> {
    for (const [name, config] of Object.entries(this.servers)) {
      const client = new McpClient(name, config);
      try {
        await client.connect();
        this.clients.set(name, client);
        this.tools.push(...(await client.listTools()));
      } catch (err: any) {
        this.errors[name] = err?.message || String(err);
        client.close();
      }
    }
    return this.tools;
  }

  listTools(): McpToolInfo[] {
    return [...this.tools];
  }

  serverNames(): string[] {
    return Object.keys(this.servers);
  }

  async callTool(namespacedName: string, args: unknown): Promise<string> {
    const tool = this.tools.find((t) => t.namespacedName === namespacedName);
    if (!tool) return `Error: unknown MCP tool ${namespacedName}`;
    const client = this.clients.get(tool.server);
    if (!client) return `Error: MCP server ${tool.server} is not connected`;
    return client.callTool(tool.name, args);
  }

  close(): void {
    for (const client of this.clients.values()) client.close();
    this.clients.clear();
    this.tools = [];
  }
}
