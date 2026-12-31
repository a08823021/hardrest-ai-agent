// Default MCP servers that ship with hardrest.
//
// The bug-hunter skill is a default skill, and its MCP server is a
// default server: when the bundled binary is installed, hardrest
// registers it automatically. A user-configured `bug-hunter` entry
// in mcpServers always wins. When no binary is found the skill
// still loads; only its tools are absent, and /skills says so.
//
// Binary lookup order:
//   1. $BUG_HUNTER_MCP_BIN
//   2. ~/.hardrest/bin/bug-hunter-mcp   (install.sh builds it here)
//   3. bug-hunter-mcp on PATH

import fs from 'fs';
import os from 'os';
import path from 'path';
import type { McpServerConfig } from './mcp.js';

export function bugHunterMcpBinary(
  env: NodeJS.ProcessEnv = process.env,
  homeDir: string = os.homedir()
): string | null {
  const candidates = [
    env.BUG_HUNTER_MCP_BIN,
    path.join(homeDir, '.hardrest', 'bin', 'bug-hunter-mcp')
  ];
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) return candidate;
  }
  for (const dir of (env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    const candidate = path.join(dir, 'bug-hunter-mcp');
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

/**
 * Merge default servers under the user's configured servers.
 * User config wins per server name.
 */
export function withDefaultMcpServers(
  configured: Record<string, McpServerConfig>,
  env: NodeJS.ProcessEnv = process.env,
  homeDir: string = os.homedir()
): Record<string, McpServerConfig> {
  if (configured['bug-hunter']) return configured;
  const binary = bugHunterMcpBinary(env, homeDir);
  if (!binary) return configured;
  return { 'bug-hunter': { command: binary, args: [] }, ...configured };
}
