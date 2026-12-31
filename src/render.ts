import chalk from 'chalk';

// NO_COLOR / HARDREST_PLAIN: plain text mode for screen readers and logs.
if (process.env.NO_COLOR !== undefined || process.env.HARDREST_PLAIN === '1') {
  chalk.level = 0;
}

// ── Theme ──────────────────────────────────────────────────────────────────
// One place to retune every color in the UI. Each field is a chalk instance,
// so callers can chain (`theme.tool.bold(...)`). Swap a hex here and it changes
// everywhere that color is used — the thinking stream, tool headers, and labels
// in index.ts all import from this object.
// The one brand color. Both the `tool` token style and the `accent` UI role use
// it — change this single hex to re-skin the whole UI.
const BRAND = '#5ccfe6';

export const theme = {
  // ── Token colors (semantic highlighting inside the thinking stream) ──
  path: chalk.hex('#8fe388'), // pale green — file paths
  tool: chalk.hex(BRAND), // cyan — tool names / activity
  quote: chalk.hex('#ff7ac6'), // pink — quoted & backticked spans
  num: chalk.hex('#ffd580'), // amber — bare numbers
  url: chalk.hex('#82aaff').underline, // blue underline — full URLs
  constant: chalk.hex('#ff966c'), // orange — CONSTANT_CASE / env vars
  flag: chalk.hex('#c099ff'), // violet — CLI flags (--flag, -f)
  base: chalk.dim, // dim gray — ordinary reasoning text

  // ── UI roles (the chrome: banner, prompts, labels, spinner) ──
  accent: chalk.hex(BRAND), // the single brand color (== tool)
  dim: chalk.dim, // muted secondary text
  ok: chalk.hex('#8fe388'), // green — healthy / "on" states
  danger: chalk.hex('#ff6b6b'), // red — bypass / destructive
  warn: chalk.hex('#ffd580') // amber — caution states
};

// Back-compat: `pink` is still imported by index.ts and tests. It's the quote color.
export const pink = theme.quote;

const TOOL_NAME = /^(?:read_file|write_file|edit_file|list_dir|run_command|grep_search)$/;

// Which theme color a highlighted token gets, by what kind of token it is.
function colorFor(token: string): (s: string) => string {
  if (/^`.*`$/.test(token) || /^".*"$/.test(token)) return theme.quote;
  if (/^https?:\/\//.test(token)) return theme.url;
  if (TOOL_NAME.test(token)) return theme.tool;
  if (/^[A-Z][A-Z0-9_]{2,}$/.test(token)) return theme.constant;
  if (/^--?[a-z]/.test(token)) return theme.flag;
  if (/^\d[\d,.]*$/.test(token)) return theme.num;
  return theme.path; // file/path-ish
}

// Chunks worth highlighting inside a line of reasoning: `backticked` and "quoted"
// spans, URLs, the agent's own tool names, file/path-ish tokens (has a slash or a
// known code extension), and bare numbers. Matched on whole lines, so
// split-across-chunk names are already reassembled by the time this runs. URLs
// come first so a full http(s) link is taken whole instead of its path tail.
export const THINK_HIGHLIGHT =
  /(https?:\/\/[^\s)]+|`[^`]+`|"[^"]+"|\b(?:read_file|write_file|edit_file|list_dir|run_command|grep_search)\b|\b[\w.\/-]*\/[\w.\/-]+\b|\b[\w-]+\.(?:ts|tsx|js|jsx|json|md|py|sh|ya?ml|txt|css|html)\b|\b[A-Z][A-Z0-9_]{2,}\b|(?<![\w-])--?[a-z][\w-]*|\b\d[\d,.]*\b)/g;

// Styles one complete line of reasoning: dim gray base text, with each
// highlighted token colored by its kind (path = green, tool = cyan, quote = pink).
export function styleThinkingLine(line: string): string {
  let out = '';
  let last = 0;
  for (const m of line.matchAll(THINK_HIGHLIGHT)) {
    const start = m.index ?? 0;
    out += theme.base(line.slice(last, start));
    out += colorFor(m[0])(m[0]);
    last = start + m[0].length;
  }
  out += theme.base(line.slice(last));
  return out;
}

// Compact one-line summary of a tool call's arguments for the activity display.
export function summarizeArgs(name: string, args: any): string {
  if (!args) return '';
  if (name === 'run_command') return args.command ?? '';
  if (name === 'grep_search') return `/${args.pattern}/ in ${args.path ?? '.'}`;
  if (args.path) return args.path;
  return '';
}

// ── hardrest UI helpers ────────────────────────────────────────────────────

export const COMMANDS = [
  '/mode',
  '/posture',
  '/skills',
  '/thinking',
  '/model',
  '/copy',
  '/doctor',
  '/save',
  '/load',
  '/resume',
  '/sessions',
  '/delete-session',
  '/export',
  '/diff',
  '/checkpoint',
  '/checkpoints',
  '/undo',
  '/usage',
  '/updates',
  '/latest',
  '/commands',
  '/mcp',
  '/help',
  '/exit',
  '/quit'
] as const;

export function filterCommands(prefix: string): string[] {
  const needle = prefix.toLowerCase();
  return COMMANDS.filter((command) => command.startsWith(needle));
}

export interface StatusLineInput {
  model: string;
  provider: string;
  totalTokens: number;
  durationMs?: number;
  bypass: boolean;
}

export function statusLine(input: StatusLineInput): string {
  const parts = [
    input.model,
    input.provider,
    `${input.totalTokens} tokens`,
    input.bypass ? 'bypass' : 'ask'
  ];
  if (input.durationMs !== undefined) {
    parts.push(`${(input.durationMs / 1000).toFixed(1)}s`);
  }
  return parts.join(' · ');
}

// OSC 52 clipboard write. Terminals that support it copy the text;
// others ignore the sequence, so callers also print a fallback note.
export function osc52(text: string): string {
  return `\x1b]52;c;${Buffer.from(text, 'utf-8').toString('base64')}\x07`;
}

export function plainMode(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NO_COLOR !== undefined || env.HARDREST_PLAIN === '1';
}

// ── Markdown render ────────────────────────────────────────────────────────
// Small terminal markdown renderer: headings, code fences with language
// label, inline code, bold, links, and lists. Raw text stays in history;
// this only changes display.

export function renderMarkdown(text: string): string {
  const lines = text.split('\n');
  const out: string[] = [];
  let inFence = false;
  for (const line of lines) {
    const fence = line.match(/^```(\w*)\s*$/);
    if (fence) {
      out.push(inFence ? theme.dim('```') : theme.dim('```' + (fence[1] || 'code')));
      inFence = !inFence;
      continue;
    }
    if (inFence) {
      out.push(theme.dim(line));
      continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      out.push(theme.accent.bold(heading[2]));
      continue;
    }
    let rendered = line
      .replace(/`([^`]+)`/g, (_m, code) => theme.quote(code))
      .replace(/\*\*([^*]+)\*\*/g, (_m, bold) => theme.accent.bold(bold))
      .replace(
        /\[([^\]]+)\]\((https?:[^)]+)\)/g,
        (_m, label, url) => `${label} (${theme.url(url)})`
      );
    rendered = rendered.replace(/^(\s*)[-*]\s+/, '$1• ');
    out.push(rendered);
  }
  return out.join('\n');
}
