#!/usr/bin/env node
import readline from 'readline';
import os from 'os';
import path from 'path';
import fs from 'fs';
import { spawnSync } from 'child_process';
import dotenv from 'dotenv';
import chalk from 'chalk';
import { HardrestAgent } from './agent.js';
import { loadConfig } from './config.js';
import {
  saveSession,
  loadSession,
  listSessions,
  deleteSession,
  pruneSessions,
  searchSessions
} from './session.js';
import { compileExtraDenylist, isCatastrophic } from './denylist.js';
import {
  COMMANDS,
  filterCommands,
  osc52,
  statusLine,
  theme,
  summarizeArgs,
  renderMarkdown
} from './render.js';
import { formatChangelog, loadChangelog } from './updates.js';
import {
  createToolPolicy,
  previewUntrackedFiles,
  sandboxBackend,
  type ExecutionProfile
} from './tools.js';
import { resolveProviderProfile, providerDisclosure } from './provider.js';
import { buildApprovalPreview } from './preview.js';
import { createCheckpoint, restoreCheckpoint, listCheckpoints } from './checkpoint.js';
import { TuiSession } from './tui.js';
import { RenderSession } from './render-session.js';
import { withDefaultMcpServers, bugHunterMcpBinary } from './default-mcp.js';
import { BUILTIN_SKILLS } from './skills.js';
import { isPosture, POSTURES } from './prompts.js';

type CliOptions = {
  command: 'interactive' | 'exec';
  prompt?: string;
  help: boolean;
  version: boolean;
  profile: ExecutionProfile;
  profileExplicit: boolean;
  allowNetwork: boolean;
  allowChanges: boolean;
  tui: boolean;
  workspace: string;
};

/**
 * Parses command-line arguments into CLI options.
 *
 * @param argv - Command-line arguments excluding the executable path
 * @returns Parsed command, flags, workspace, execution profile, and optional prompt
 */
function parseCli(argv: string[]): CliOptions {
  const options: CliOptions = {
    command: argv[0] === 'exec' ? 'exec' : 'interactive',
    help: false,
    version: false,
    profile: 'sandbox',
    profileExplicit: false,
    allowNetwork: false,
    allowChanges: false,
    tui: false,
    workspace: process.cwd()
  };
  const input = options.command === 'exec' ? argv.slice(1) : argv;
  const prompt: string[] = [];
  for (let i = 0; i < input.length; i++) {
    const arg = input[i];
    if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--version' || arg === '-v') options.version = true;
    else if (arg === '--allow-network') options.allowNetwork = true;
    else if (arg === '--allow-changes') options.allowChanges = true;
    else if (arg === '--tui') options.tui = true;
    else if (arg === '--profile') {
      const profile = input[++i];
      if (profile !== 'sandbox' && profile !== 'unsafe-host')
        throw new Error('--profile must be sandbox or unsafe-host');
      options.profile = profile;
      options.profileExplicit = true;
    } else if (arg === '--workspace') {
      const workspace = input[++i];
      if (!workspace) throw new Error('--workspace requires a path');
      options.workspace = workspace;
    } else if (arg.startsWith('-')) throw new Error(`Unknown option: ${arg}`);
    else if (options.command === 'exec') prompt.push(arg);
    else throw new Error(`Unexpected argument: ${arg}`);
  }
  options.prompt = prompt.join(' ').trim() || undefined;
  return options;
}

const packageJson = JSON.parse(
  fs.readFileSync(new URL('../package.json', import.meta.url), 'utf-8')
);
const CLI_HELP = `hardrest ${packageJson.version}

Usage:
  hardrest [options]
  hardrest exec [options] <prompt>

Options:
  -h, --help                 Show help without provider credentials
  -v, --version              Show version without provider credentials
  --workspace <path>         Restrict tools to this workspace (default: cwd)
  --profile sandbox          Bubblewrap boundary; fails closed if unavailable (default)
  --profile unsafe-host      Explicit expert opt-in to unrestricted host commands
  --allow-network            Allow command network inside the sandbox
  --allow-changes            Permit destructive tools in non-interactive exec mode
  --tui                      Full-screen TUI layout (or set HARDREST_TUI=1)`;

let cli: CliOptions;
try {
  cli = parseCli(process.argv.slice(2));
} catch (error: any) {
  console.error(`hardrest: ${error.message}\nRun hardrest --help for usage.`);
  process.exit(2);
}
if (cli.help) {
  console.log(CLI_HELP);
  process.exit(0);
}
if (cli.version) {
  console.log(packageJson.version);
  process.exit(0);
}
if (cli.command === 'exec' && !cli.prompt) {
  console.error('hardrest exec requires a prompt.');
  process.exit(2);
}
try {
  if (!fs.statSync(cli.workspace).isDirectory()) throw new Error('workspace is not a directory');
} catch {
  console.error(`hardrest: workspace does not exist or is not a directory: ${cli.workspace}`);
  process.exit(2);
}

const HOME_ENV_PATH = path.join(os.homedir(), '.hardrest', '.env');
const OPEND_HOME_ENV_PATH = path.join(os.homedir(), '.opend', '.env');

// Project-local .env first (dotenv won't override an already-set var), then the
// global home file, so the key is found no matter where opend is launched. Because
// dotenv never overrides an already-set var, load order is precedence order:
// exported env > ./.env > ~/.hardrest/.env > ~/.opend/.env (legacy) >
// apiKey in ~/.hardrestrc.json (resolved in loadConfig).
dotenv.config({ quiet: true });
dotenv.config({ path: HOME_ENV_PATH, quiet: true });
dotenv.config({ path: OPEND_HOME_ENV_PATH, quiet: true });

const config = loadConfig();
const provider = resolveProviderProfile(
  config.baseUrl,
  config.model,
  config.contextTokensConfigured ? config.contextTokens : undefined
);

if (provider.requiresApiKey && !config.apiKey) {
  console.error(
    theme.danger(`\nNo API key found for ${provider.label}.`) +
      theme.dim(' Set it up once (works from any directory):')
  );
  console.error(
    theme.accent('  mkdir -p ~/.hardrest && echo "HARDREST_API_KEY=your-key" > ~/.hardrest/.env')
  );
  console.error(
    theme.dim('Or export HARDREST_API_KEY in your shell, or add "apiKey" to ~/.hardrestrc.json.')
  );
  if (provider.kind === 'griphub')
    console.error(
      theme.dim('Get a key at ') + chalk.underline('https://griphubrouter.web.id') + '\n'
    );
  process.exit(1);
}

const toolPolicy = createToolPolicy({
  workspaceRoot: cli.workspace,
  executionProfile: cli.profile,
  allowNetwork: cli.allowNetwork,
  timeoutMs: config.commandTimeoutMs
});

if (cli.profile === 'unsafe-host') {
  console.error(
    theme.danger.bold(
      'WARNING: unsafe-host is active. Model commands can affect the full machine and network.'
    )
  );
}

try {
  pruneSessions(config.sessionRetentionDays);
} catch (error: any) {
  console.error(
    theme.warn(
      `Warning: session retention maintenance failed (${error.message}); continuing startup.`
    )
  );
}

const extraDenylist = compileExtraDenylist(config.extraDenylist);

let bypass = config.bypassDefault;

// Whether to render the reasoning panel. This is a *display* switch only — the
// model still produces reasoning (that's governed server-side by
// server-side reasoning); this just hides it from the terminal.
let showThinking = config.showThinking;

function modeLabel(): string {
  return bypass
    ? theme.danger.bold('bypass · auto-approving edits & commands')
    : theme.ok.bold('ask · confirming destructive actions');
}

function postureLabel(): string {
  const posture = agent.getPosture();
  if (posture === 'raw') return theme.warn.bold('raw · uncensored persona, no coding scaffolding');
  if (posture === 'bug-hunter')
    return theme.danger.bold('bug-hunter · default bug-hunter skill, full hunt mode');
  return theme.accent.bold('coding · uncensored agentic coding assistant');
}

function thinkingLabel(): string {
  return showThinking
    ? theme.ok.bold('shown · reasoning panel visible')
    : theme.dim.bold('hidden · reasoning runs, just not shown');
}

// Ask mode: a single accent chevron. Bypass mode: a red root-style `#` prefix —
// `#` reads as "root shell / this can bite you", which is exactly bypass's tradeoff.
function promptText(): string {
  if (cli.profile === 'unsafe-host') return theme.danger.bold('[UNSAFE HOST] # ❯ ');
  return bypass ? theme.danger.bold('# ❯ ') : theme.accent.bold('❯ ');
}

let render: RenderSession | null = null;
let streaming = false;
let controller: AbortController | null = null;
let rl: readline.Interface | undefined;
let tui: TuiSession | null = null;
const tuiMode = () =>
  cli.command === 'interactive' &&
  (cli.tui || process.env.HARDREST_TUI === '1') &&
  !!process.stdout.isTTY;
function prompt(): void {
  if (tui) tui.draw();
  else rl?.prompt();
}
function shutdown(code: number): never {
  tui?.stop();
  process.exit(code);
}

const agent = new HardrestAgent({
  apiKey: config.apiKey,
  baseUrl: config.baseUrl,
  model: config.model,
  posture: config.posture,
  contextTokens: config.contextTokens,
  contextTokensConfigured: config.contextTokensConfigured,
  maxRetries: config.maxRetries,
  pricing: config.pricing,
  temperature: config.temperature,
  maxIterations: config.maxIterations,
  commandTimeoutMs: config.commandTimeoutMs,
  summarizeOnPrune: config.summarizeOnPrune,
  maxSummaryTokens: config.maxSummaryTokens,
  mcpServers: withDefaultMcpServers(config.mcpServers),
  skills: config.skills,
  toolPolicy,
  onThinking: (text) => {
    if (cli.command === 'exec') {
      if (showThinking) process.stderr.write(text);
    } else if (tui) {
      if (showThinking) tui.stream(theme.dim(text));
    } else if (showThinking) render?.thinking(text);
  },
  onContent: (text) => {
    if (cli.command === 'exec') process.stdout.write(text);
    else if (tui) tui.stream(text);
    else render?.content(text);
  },
  onToolStart: (name, args) => {
    if (cli.command === 'exec')
      process.stderr.write(`\n[tool] ${name} ${summarizeArgs(name, args)}\n`);
    else if (tui) tui.append(theme.tool(`[tool] ${name} ${summarizeArgs(name, args)}`));
    else render?.toolStart(name, args);
  },
  onToolEnd: (name, result) => {
    if (cli.command === 'exec')
      process.stderr.write(`[tool-result] ${name}: ${result.slice(0, 300).replace(/\n/g, ' ')}\n`);
    else if (tui)
      tui.append(theme.dim(`[tool-result] ${name}: ${result.slice(0, 300).replace(/\n/g, ' ')}`));
    else render?.toolEnd(name, result);
  },
  onNotice: (message) => {
    if (cli.command === 'exec') process.stderr.write(`[notice] ${message}\n`);
    else if (tui) tui.append(theme.warn(`[notice] ${message}`));
    else render?.notice(message);
  },
  onConfirm: async (name, args) => {
    const catastrophic = isCatastrophic(name, args, extraDenylist);

    let previewSafe = true;
    let previewText = '';
    let operation = '';
    if (name === 'write_file' || name === 'edit_file') {
      try {
        const preview = buildApprovalPreview(name, args, toolPolicy);
        previewSafe = preview.safe;
        previewText = preview.text;
        operation = preview.operation;
      } catch (error: any) {
        previewSafe = false;
        previewText = `Refusing approval: ${error.message}`;
      }
    }

    if (cli.command === 'exec') {
      if (previewText)
        process.stderr.write(`\n${operation.toUpperCase()} ${args.path}\n${previewText}\n`);
      return cli.allowChanges && previewSafe && !catastrophic;
    }

    // In bypass mode, wave through everything except catastrophic commands.
    if (bypass && !catastrophic && previewSafe) return true;

    if (catastrophic) {
      console.log(
        '\n' + theme.danger.bold('CATASTROPHIC COMMAND — confirming even in bypass mode:')
      );
    } else {
      console.log('\n' + theme.danger.bold('SECURITY WARNING:'));
    }
    if (name === 'run_command') {
      console.log('The agent wants to run the following shell command:');
      console.log(chalk.bgBlack.white('  $ ' + args.command));
    } else if (name === 'write_file') {
      console.log(`The agent wants to ${operation} file: ` + theme.accent(args.path));
      console.log(previewText);
    } else if (name === 'edit_file') {
      console.log('The agent wants to edit file: ' + theme.accent(args.path));
      console.log(previewText);
    }

    if (!previewSafe) return false;

    // Use the main `rl` interface for the confirmation question — creating a second
    // readline interface on the same stdin causes the "y" to be consumed by the nested
    // interface AND re-emitted to the main rl's 'line' handler when it resumes,
    // producing the "yy" double-input and re-running the same agent turn.
    if (tui) {
      const choice = await tui.confirm();
      if (choice === 'a') {
        bypass = true;
        console.log(
          theme.dim('Bypass mode on for this session. Catastrophic commands still confirm.')
        );
        return true;
      }
      return choice === 'y';
    }
    return new Promise<boolean>((resolve) => {
      rl!.question(
        theme.warn.bold('Allow this action? [y]es / [n]o / [a]lways this session: '),
        (answer) => {
          const choice = answer.trim().toLowerCase();
          if (choice === 'a' || choice === 'always') {
            bypass = true;
            rl?.setPrompt(promptText());
            console.log(
              theme.dim('Bypass mode on for this session. Catastrophic commands still confirm.')
            );
            resolve(true);
            return;
          }
          resolve(choice === 'y' || choice === 'yes');
        }
      );
    });
  }
});

const HELP_TEXT = [
  theme.accent('/mode') + theme.dim(' (or /bypass, /auto) — toggle ask ⇄ bypass permission mode'),
  theme.accent('/posture') + theme.dim(' — cycle coding → bug-hunter → raw system prompt'),
  theme.accent('/skills') + theme.dim(' — list built-in default skills and MCP state'),
  theme.accent('/thinking') +
    theme.dim(' — toggle the reasoning panel shown ⇄ hidden (display only)'),
  theme.accent('/save [name]') + theme.dim(' — save the current conversation to disk'),
  theme.accent('/load <name>') + theme.dim(' — restore a previously saved conversation'),
  theme.accent('/sessions') + theme.dim(' — list saved conversations'),
  theme.accent('/delete-session <name>') + theme.dim(' — delete a saved conversation'),
  theme.accent('/diff') + theme.dim(' — review Git changes and untracked paths'),
  theme.accent('/checkpoint') + theme.dim(' — snapshot the workspace before a task'),
  theme.accent('/checkpoints') + theme.dim(' — list recovery snapshots'),
  theme.accent('/undo <id>') + theme.dim(' — explicitly restore a checkpoint'),
  theme.accent('/model [id]') + theme.dim(' — show or switch the model for this session'),
  theme.accent('/copy') + theme.dim(' — copy the last answer (OSC 52)'),
  theme.accent('/doctor') + theme.dim(' — check provider, workspace, sandbox, and config'),
  theme.accent('/resume') + theme.dim(' — load the most recent saved session'),
  theme.accent('/export [name]') + theme.dim(' — export the conversation to a markdown file'),
  theme.accent('/plan') + theme.dim(' — toggle plan mode (read-only, no changes applied)'),
  theme.accent('/review') + theme.dim(' — review current git changes with the agent'),
  theme.accent('/image <path> [prompt]') + theme.dim(' — send an image with a prompt'),
  theme.accent('/search <text>') + theme.dim(' — search saved sessions'),
  theme.accent('/render') + theme.dim(' — render the last answer as markdown'),
  theme.accent('/mcp') + theme.dim(' — list MCP servers and their tools'),
  theme.accent('/commands [prefix]') + theme.dim(' — list commands, optionally filtered'),
  theme.accent('/usage') + theme.dim(' — show token usage (and cost, if pricing is configured)'),
  theme.accent('/updates') +
    theme.dim(' — list changes & fixes by date') +
    theme.dim(' (alias: ') +
    theme.accent('/latest') +
    theme.dim(')'),
  theme.accent('/help') + theme.dim(' — show this list'),
  theme.accent('clear') + theme.dim(' — wipe conversation history'),
  theme.accent('exit') +
    theme.dim(' / ') +
    theme.accent('quit') +
    theme.dim(' — quit (Ctrl+C also cancels an in-flight answer first)')
].join('\n');

/**
 * Summarizes Git changes in the configured workspace.
 *
 * Includes repository status, staged and unstaged diffs, and previews of untracked regular files.
 *
 * @returns A formatted change summary, or a message indicating that the workspace is not a supported Git repository or has no changes.
 */
function workspaceDiff(): string {
  const status = spawnSync('git', ['status', '--short', '--untracked-files=all'], {
    cwd: toolPolicy.workspaceRoot,
    encoding: 'utf-8'
  });
  if (status.status !== 0) return 'Current workspace is not a supported Git repository.';
  const diff = spawnSync('git', ['diff', '--no-ext-diff', '--', '.'], {
    cwd: toolPolicy.workspaceRoot,
    encoding: 'utf-8'
  });
  const cached = spawnSync('git', ['diff', '--cached', '--no-ext-diff', '--', '.'], {
    cwd: toolPolicy.workspaceRoot,
    encoding: 'utf-8'
  });
  const untracked = status.stdout
    .split('\n')
    .filter((line) => line.startsWith('?? '))
    .map((line) => line.slice(3));
  const untrackedPreviews = previewUntrackedFiles(untracked, toolPolicy);
  const output = [status.stdout.trim(), cached.stdout.trim(), diff.stdout.trim(), untrackedPreviews]
    .filter(Boolean)
    .join('\n\n');
  return output || 'No Git changes in the workspace.';
}

/**
 * Prints the interactive CLI banner with agent, workspace, execution boundary, and session settings.
 */
function printBanner() {
  const bar = theme.accent('▌');
  const line = (s = '') => console.log(s ? bar + ' ' + s : bar);
  const key = (k: string) => theme.dim(k.padEnd(10));
  console.log('');
  line(theme.accent.bold('hardrest') + theme.dim(' · cli coding agent on GripHub Router'));
  line();
  line(key('model') + theme.ok(agent.getModel()));
  line(key('provider') + theme.dim(providerDisclosure(agent.getProviderProfile())));
  line(key('workspace') + theme.accent(toolPolicy.workspaceRoot));
  line(
    key('boundary') +
      (cli.profile === 'unsafe-host'
        ? theme.danger.bold('UNSAFE HOST · unrestricted effects')
        : theme.ok(
            `${sandboxBackend()} · workspace write · network ${cli.allowNetwork ? 'allowed' : 'blocked'}`
          ))
  );
  line(key('mode') + modeLabel());
  line(key('posture') + postureLabel());
  line(key('thinking') + thinkingLabel());
  line();
  line(theme.dim('/help for commands · /commands for the palette · /copy copies the last answer'));
  if (cli.profile === 'unsafe-host')
    line(theme.danger.bold('WARNING: unsafe-host can affect the full machine and network.'));
  console.log('');
}

if (cli.command === 'exec') {
  try {
    await agent.chat(cli.prompt!);
    process.exit(0);
  } catch (error: any) {
    console.error(`\nhardrest exec failed: ${error.message}`);
    process.exit(1);
  }
}

if (tuiMode()) {
  const realLog = console.log.bind(console);
  const realError = console.error.bind(console);
  tui = new TuiSession({
    header: () =>
      theme.accent.bold(' hardrest ') +
      theme.dim(
        `· ${agent.getModel()} · ${agent.getProviderProfile().label} · ${toolPolicy.workspaceRoot}`
      ),
    status: () => {
      const usage = agent.getUsage();
      const mcp = agent.mcpStatus();
      return theme.dim(
        ` ${bypass ? 'bypass' : 'ask'} · ${agent.getPosture()} · ${usage.totalTokens} tokens` +
          ` · mcp ${mcp.tools.length} tools · ${cli.profile}`
      );
    },
    prompt: () => promptText(),
    hint: (input) => {
      if (input.startsWith('/')) {
        const hits = filterCommands(input.split(' ')[0]);
        return theme.dim(hits.length ? hits.join('  ') : 'no command matches');
      }
      return theme.dim(
        'Enter send · PgUp/PgDn scroll · Ctrl+L clear · Ctrl+C cancel · /help commands'
      );
    },
    onSubmit: (line) => {
      lineQueue = lineQueue
        .then(() => handleLine(line))
        .catch((err: any) => {
          console.error(theme.danger('Unexpected error: ' + err.message));
        });
      return lineQueue;
    },
    onCancel: () => {
      if (streaming && controller) {
        controller.abort();
        tui?.append(theme.warn('Cancelled.'));
      } else {
        autoSaveOnExit();
        shutdown(0);
      }
    }
  });
  console.log = (...args: any[]) => tui?.append(args.map(String).join(' '));
  console.error = (...args: any[]) => tui?.append(args.map(String).join(' '));
  process.on('exit', () => {
    console.log = realLog;
    console.error = realError;
  });
  tui.start();
  tui.append(theme.dim('hardrest TUI. Type /help for commands. /doctor checks the setup.'));
} else {
  printBanner();
  rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: promptText(),
    completer: (line: string) => {
      const hits = line.startsWith('/') ? filterCommands(line) : [];
      return [hits.length ? hits : [...COMMANDS], line];
    }
  });
  prompt();
}

// Silently saves the current conversation when the session ends so work is
/**
 * Saves the current session on exit when automatic saving is enabled and the conversation contains user or assistant messages.
 */
function autoSaveOnExit(): void {
  if (!config.autoSave) return;
  const history = agent.getHistory();
  // history[0] is always the system prompt — only save if there are actual user/assistant turns.
  if (history.filter((m: any) => m.role !== 'system').length === 0) return;
  try {
    const name = new Date().toISOString().replace(/[:.]/g, '-');
    const savedPath = saveSession(name, {
      model: agent.getModel(),
      posture: agent.getPosture(),
      messages: history,
      summary: agent.getSummary()
    });
    console.log(theme.dim('\nAuto-saved session → ' + savedPath));
  } catch {
    // Best-effort — never crash on exit just because auto-save failed.
  }
}

function printUsage() {
  const u = agent.getUsage();
  let line =
    theme.dim('Tokens — prompt: ') +
    theme.accent(u.promptTokens) +
    theme.dim(', completion: ') +
    theme.accent(u.completionTokens) +
    theme.dim(', total: ') +
    theme.accent(u.totalTokens);
  if (u.priced) {
    line += theme.dim(' · cost: ') + theme.ok('$' + u.cost.toFixed(4));
  }
  console.log('\n' + line + '\n');
}

// `readline`'s 'line' event does not wait for an async listener to resolve before
// firing the next one. Piped/scripted input (or a human pasting several lines, or
// double-hitting Enter) can therefore queue multiple lines before the first
// finishes — e.g. `exit` could call process.exit(0) while an earlier `agent.chat`
// call is still mid-stream, killing it outright. Serialize handling through a
// promise chain so every line is fully processed, strictly in order, before the
// next one starts. Ctrl+C (SIGINT, below) is unaffected and still cancels
// immediately regardless of this queue.
let lineQueue: Promise<void> = Promise.resolve();
let automaticCheckpoint: string | null = null;
let lastAnswer = '';

async function runTurn(promptTextInput: string, imageDataUrl?: string): Promise<void> {
  if (!automaticCheckpoint) {
    try {
      automaticCheckpoint = createCheckpoint(toolPolicy.workspaceRoot);
      console.log(theme.dim(`\nRecovery checkpoint → ${automaticCheckpoint}`));
    } catch (err: any) {
      console.error(
        theme.warn(
          `\nWarning: recovery checkpoint unavailable (${err.message}); continuing without one.`
        )
      );
    }
  }

  render = tui ? null : new RenderSession();
  controller = new AbortController();
  streaming = true;

  const turnStartedAt = Date.now();
  try {
    lastAnswer = imageDataUrl
      ? await agent.chatWithImage(promptTextInput, imageDataUrl, controller.signal)
      : await agent.chat(promptTextInput, controller.signal);
    render?.finish();
    const usage = agent.getUsage();
    console.log(
      theme.dim(
        statusLine({
          model: agent.getModel(),
          provider: agent.getProviderProfile().label,
          totalTokens: usage.totalTokens,
          durationMs: Date.now() - turnStartedAt,
          bypass
        })
      )
    );
    if (config.showUsagePerTurn) printUsage();
  } catch (err: any) {
    if (render) render.error(err.message);
    else tui?.append(theme.danger('Error: ' + err.message));
  } finally {
    streaming = false;
    controller = null;
    render = null;
  }
}

/**
 * Processes an interactive CLI input line as a command or agent prompt.
 *
 * @param line - The raw input line to process
 */
async function handleLine(line: string): Promise<void> {
  const input = line.trim();

  if (!input) {
    prompt();
    return;
  }

  const lower = input.toLowerCase();

  if (lower === 'exit' || lower === 'quit' || lower === '/exit' || lower === '/quit') {
    autoSaveOnExit();
    if (!tui) console.log(theme.accent('\nGoodbye!'));
    shutdown(0);
  }

  if (lower === 'clear') {
    agent.clearHistory();
    if (tui) tui.clear();
    else console.clear();
    console.log(theme.accent('Conversation history cleared.\n'));
    prompt();
    return;
  }

  if (lower === '/help') {
    console.log('\n' + HELP_TEXT + '\n');
    prompt();
    return;
  }

  if (lower === '/mode' || lower === '/bypass' || lower === '/auto') {
    bypass = !bypass;
    console.log(
      '\nPermission mode → ' +
        modeLabel() +
        (bypass ? theme.dim('  (catastrophic commands still confirmed)') : '') +
        '\n'
    );
    rl?.setPrompt(promptText());
    prompt();
    return;
  }

  if (lower === '/posture') {
    const idx = POSTURES.indexOf(agent.getPosture());
    const next = POSTURES[(idx + 1) % POSTURES.length];
    agent.setPosture(next);
    console.log('\nPosture → ' + postureLabel() + '\n');
    prompt();
    return;
  }

  if (lower === '/skills') {
    console.log('');
    for (const skill of BUILTIN_SKILLS) {
      const active =
        agent.getPosture() === 'bug-hunter' && skill.name === 'bug-hunter'
          ? 'active (posture)'
          : config.skills.includes(skill.name)
            ? 'active (default)'
            : 'off';
      console.log(
        '  ' + theme.accent(skill.name) + theme.dim(` — ${active}`) + '\n    ' + skill.description
      );
    }
    console.log(
      theme.dim(
        bugHunterMcpBinary()
          ? '  bug-hunter MCP: ' + bugHunterMcpBinary()
          : '  bug-hunter MCP binary not installed; build mcp/bug-hunter or rerun install.sh with Go present.'
      ) + '\n'
    );
    prompt();
    return;
  }

  if (lower === '/thinking') {
    showThinking = !showThinking;
    console.log('\nThinking → ' + thinkingLabel() + '\n');
    prompt();
    return;
  }

  if (lower === '/usage') {
    printUsage();
    prompt();
    return;
  }

  if (lower === '/updates' || lower === '/latest') {
    const raw = loadChangelog();
    if (!raw) {
      console.log('\n' + theme.dim('no changelog found') + '\n');
    } else {
      console.log('\n' + formatChangelog(raw) + '\n');
    }
    prompt();
    return;
  }

  if (lower === '/sessions') {
    const sessions = listSessions();
    if (sessions.length === 0) {
      console.log(theme.dim('\nNo saved sessions yet. Use /save [name] to create one.\n'));
    } else {
      console.log('');
      for (const s of sessions) {
        console.log(
          theme.accent(s.name) + theme.dim(`  (${s.messages} messages, saved ${s.savedAt})`)
        );
      }
      console.log('');
    }
    prompt();
    return;
  }

  if (lower.startsWith('/delete-session ')) {
    const name = input.slice('/delete-session'.length).trim();
    console.log(
      deleteSession(name)
        ? theme.accent(
            `\nDeleted session ${name}. Filesystem deletion cannot guarantee physical-media erasure.\n`
          )
        : theme.dim(`\nNo saved session named ${name}.\n`)
    );
    prompt();
    return;
  }

  if (lower === '/diff') {
    console.log('\n' + workspaceDiff() + '\n');
    prompt();
    return;
  }

  if (lower === '/checkpoint') {
    try {
      const id = createCheckpoint(toolPolicy.workspaceRoot);
      automaticCheckpoint = id;
      console.log(theme.accent(`\nCreated checkpoint ${id}.\n`));
    } catch (err: any) {
      console.error(theme.danger(`\nCheckpoint failed: ${err.message}\n`));
    }
    prompt();
    return;
  }

  if (lower === '/checkpoints') {
    const checkpoints = listCheckpoints();
    console.log(
      checkpoints.length
        ? '\n' + checkpoints.join('\n') + '\n'
        : theme.dim('\nNo checkpoints found.\n')
    );
    prompt();
    return;
  }

  if (lower.startsWith('/undo ')) {
    const id = input.slice('/undo'.length).trim();
    try {
      restoreCheckpoint(id, toolPolicy.workspaceRoot);
      automaticCheckpoint = null;
      console.log(theme.warn(`\nRestored checkpoint ${id}. Review /diff before continuing.\n`));
    } catch (err: any) {
      console.error(theme.danger(`\nRestore failed: ${err.message}\n`));
    }
    prompt();
    return;
  }

  if (lower === '/save' || lower.startsWith('/save ')) {
    const name = input.slice('/save'.length).trim() || new Date().toISOString();
    const savedPath = saveSession(name, {
      model: agent.getModel(),
      posture: agent.getPosture(),
      messages: agent.getHistory(),
      summary: agent.getSummary()
    });
    console.log(theme.accent('\nSaved session to ' + savedPath + '\n'));
    prompt();
    return;
  }

  if (lower.startsWith('/load ')) {
    const name = input.slice('/load'.length).trim();
    try {
      const data = loadSession(name);
      agent.setHistory(data.messages);
      agent.setSummary(typeof data.summary === 'string' ? data.summary : '');
      if (isPosture(data.posture)) {
        agent.setPosture(data.posture);
      }
      console.log(theme.accent(`\nLoaded session "${name}" (${data.messages.length} messages).\n`));
    } catch (err: any) {
      console.error(theme.danger('\n' + err.message + '\n'));
    }
    prompt();
    return;
  }

  if (lower === '/plan') {
    const next = !agent.isReadOnly();
    agent.setReadOnly(next);
    console.log(
      '\nPlan mode → ' +
        (next
          ? theme.warn.bold('on · read-only, changes are described not applied')
          : theme.ok.bold('off · changes allowed again')) +
        '\n'
    );
    prompt();
    return;
  }

  if (lower === '/render') {
    console.log(
      lastAnswer ? '\n' + renderMarkdown(lastAnswer) + '\n' : theme.dim('\nNo answer yet.\n')
    );
    prompt();
    return;
  }

  if (lower.startsWith('/search ')) {
    const query = input.slice('/search'.length).trim();
    const hits = searchSessions(query);
    if (hits.length === 0) {
      console.log(theme.dim(`\nNo saved session matches "${query}".\n`));
    } else {
      console.log('');
      for (const hit of hits) {
        console.log(theme.accent(hit.name) + theme.dim(`  ${hit.savedAt}`));
        console.log(theme.dim('  ' + hit.snippet));
      }
      console.log('');
    }
    prompt();
    return;
  }

  if (lower === '/review') {
    const diff = workspaceDiff();
    await runTurn(
      'Review these workspace changes. List real bugs first with file and line evidence. ' +
        'Then list risks and missing tests. Do not edit anything.\n\n' +
        diff.slice(0, 60000)
    );
    prompt();
    return;
  }

  if (lower.startsWith('/image ')) {
    const rest = input.slice('/image'.length).trim();
    const [imagePath, ...promptParts] = rest.split(/\s+/);
    const promptTextInput =
      promptParts.join(' ') || 'Describe this image and note anything relevant to the workspace.';
    try {
      const resolved = path.resolve(toolPolicy.workspaceRoot, imagePath);
      const relative = path.relative(toolPolicy.workspaceRoot, resolved);
      if (relative.startsWith('..')) throw new Error('image must be inside the workspace');
      const ext = path.extname(resolved).toLowerCase();
      const mime: Record<string, string> = {
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.webp': 'image/webp',
        '.gif': 'image/gif'
      };
      if (!mime[ext]) throw new Error('supported image types: png, jpg, jpeg, webp, gif');
      const bytes = fs.readFileSync(resolved);
      if (bytes.length > 8 * 1024 * 1024) throw new Error('image is larger than 8 MB');
      const dataUrl = `data:${mime[ext]};base64,${bytes.toString('base64')}`;
      await runTurn(promptTextInput, dataUrl);
    } catch (err: any) {
      console.error(theme.danger('\nImage failed: ' + err.message + '\n'));
    }
    prompt();
    return;
  }

  if (lower === '/mcp') {
    const mcp = agent.mcpStatus();
    if (mcp.servers.length === 0) {
      console.log(
        theme.dim('\nNo MCP servers configured. Add mcpServers to ~/.hardrestrc.json.\n')
      );
    } else {
      console.log('');
      for (const server of mcp.servers) {
        const tools = mcp.tools.filter((tool) => tool.server === server);
        const error = mcp.errors[server];
        console.log(
          theme.accent(server) + theme.dim(error ? `  failed: ${error}` : `  ${tools.length} tools`)
        );
        for (const tool of tools) {
          console.log(
            theme.dim(
              '  ' + tool.namespacedName + (tool.description ? ' — ' + tool.description : '')
            )
          );
        }
      }
      console.log(
        theme.dim('MCP tools connect on the first turn and always ask before they run.\n')
      );
    }
    prompt();
    return;
  }

  if (lower === '/commands' || lower.startsWith('/commands ')) {
    const prefix = input.slice('/commands'.length).trim() || '/';
    const hits = filterCommands(prefix.startsWith('/') ? prefix : '/' + prefix);
    console.log('\n' + (hits.length ? hits.join('  ') : 'No command matches ' + prefix) + '\n');
    prompt();
    return;
  }

  if (lower === '/model' || lower.startsWith('/model ')) {
    const next = input.slice('/model'.length).trim();
    if (!next) {
      console.log(
        theme.dim(`\nModel: ${agent.getModel()} · provider: ${agent.getProviderProfile().label}\n`)
      );
    } else {
      agent.setModel(next);
      console.log(theme.accent(`\nModel → ${agent.getModel()}\n`));
    }
    prompt();
    return;
  }

  if (lower === '/copy') {
    if (!lastAnswer) {
      console.log(theme.dim('\nNo answer to copy yet.\n'));
    } else {
      process.stdout.write(osc52(lastAnswer));
      console.log(
        theme.dim(
          `\nCopied last answer (${lastAnswer.length} chars) via OSC 52. If your terminal blocks OSC 52, select the text manually.\n`
        )
      );
    }
    prompt();
    return;
  }

  if (lower === '/doctor') {
    const profile = agent.getProviderProfile();
    const backend = sandboxBackend();
    const probe = spawnSync(backend === 'seatbelt' ? 'sandbox-exec' : 'bwrap', ['--version'], {
      encoding: 'utf-8'
    });
    console.log('');
    console.log(theme.dim('provider  ') + profile.label + theme.dim(` (${profile.kind})`));
    console.log(theme.dim('endpoint  ') + profile.baseUrl);
    console.log(theme.dim('model     ') + agent.getModel());
    console.log(
      theme.dim('api key   ') + (config.apiKey ? theme.ok('set') : theme.danger('missing'))
    );
    console.log(theme.dim('workspace ') + toolPolicy.workspaceRoot);
    console.log(
      theme.dim('sandbox   ') +
        (cli.profile === 'unsafe-host'
          ? theme.danger('unsafe-host')
          : backend === 'unavailable'
            ? theme.danger('unavailable on this platform — use WSL or unsafe-host')
            : probe.status === 0 || backend === 'seatbelt'
              ? theme.ok(backend + ' available')
              : theme.danger(backend + ' missing — commands fail closed'))
    );
    console.log(
      theme.dim('network   ') + (cli.allowNetwork ? 'allowed in sandbox' : 'blocked in sandbox')
    );
    const mcp = agent.mcpStatus();
    console.log(
      theme.dim('mcp       ') +
        (mcp.servers.length
          ? `${mcp.servers.join(', ')} · ${mcp.tools.length} tools`
          : 'no servers configured')
    );
    console.log(theme.dim('mode      ') + modeLabel());
    console.log('');
    prompt();
    return;
  }

  if (lower === '/resume') {
    const sessions = listSessions();
    if (sessions.length === 0) {
      console.log(theme.dim('\nNo saved sessions yet.\n'));
    } else {
      const latest = sessions[0];
      try {
        const data = loadSession(latest.name);
        agent.setHistory(data.messages);
        agent.setSummary(typeof data.summary === 'string' ? data.summary : '');
        if (isPosture(data.posture)) agent.setPosture(data.posture);
        console.log(
          theme.accent(`\nResumed session "${latest.name}" (${data.messages.length} messages).\n`)
        );
      } catch (err: any) {
        console.error(theme.danger('\n' + err.message + '\n'));
      }
    }
    prompt();
    return;
  }

  if (lower === '/export' || lower.startsWith('/export ')) {
    const name = (input.slice('/export'.length).trim() || 'hardrest-export').replace(
      /[^a-zA-Z0-9._-]/g,
      '-'
    );
    const file = path.join(toolPolicy.workspaceRoot, name.endsWith('.md') ? name : name + '.md');
    const lines = [`# hardrest session export`, '', `Model: ${agent.getModel()}`, ''];
    for (const message of agent.getHistory()) {
      if (message.role === 'system') continue;
      lines.push(`## ${message.role}`, '', String(message.content ?? ''), '');
    }
    try {
      fs.writeFileSync(file, lines.join('\n'), 'utf-8');
      console.log(theme.accent(`\nExported to ${file}\n`));
    } catch (err: any) {
      console.error(theme.danger(`\nExport failed: ${err.message}\n`));
    }
    prompt();
    return;
  }

  await runTurn(input);

  prompt();
}

rl?.on('line', (line) => {
  lineQueue = lineQueue
    .then(() => handleLine(line))
    .catch((err: any) => {
      console.error(theme.danger('\nUnexpected error: ' + err.message + '\n'));
      prompt();
    });
});

rl?.on('SIGINT', () => {
  if (streaming && controller) {
    controller.abort();
    render?.cancelled();
    // The in-flight `agent.chat` promise resolves on abort; the `line` handler's
    // `finally` block resets state and re-prompts, so nothing further is needed here.
    return;
  }
  autoSaveOnExit();
  console.log(theme.accent('\nGoodbye!'));
  process.exit(0);
});

rl?.on('close', () => {
  // stdin can hit EOF (e.g. piped/scripted input finishing, or the terminal
  // closing) while a turn is still queued or streaming. Chain onto the same
  // queue as 'line' so we exit only after any in-flight work finishes, instead
  // of a bare process.exit(0) racing ahead and killing a request mid-flight.
  lineQueue = lineQueue.then(() => {
    autoSaveOnExit();
    console.log(theme.accent('\nGoodbye!'));
    process.exit(0);
  });
});
