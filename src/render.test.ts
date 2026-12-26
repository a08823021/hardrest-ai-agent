import { describe, it, expect } from 'vitest';
import { THINK_HIGHLIGHT, styleThinkingLine, summarizeArgs } from './render.js';

// chalk auto-disables color codes outside a TTY (as in test runs), so
// styleThinkingLine's output is plain text here — we assert the highlighted
// substrings are preserved verbatim and in order, not exact ANSI sequences.
describe('THINK_HIGHLIGHT / styleThinkingLine', () => {
  it('matches tool names, file paths, quoted phrases, and backticked commands', () => {
    const line =
      'I should read_file on src/index.ts, then run `npm run build`, ' +
      'per the "no preamble" rule, and check package.json.';
    const hits = [...line.matchAll(THINK_HIGHLIGHT)].map((m) => m[0]);
    expect(hits).toEqual([
      'read_file',
      'src/index.ts',
      '`npm run build`',
      '"no preamble"',
      'package.json'
    ]);
  });

  it('does not highlight ordinary reasoning with no special tokens', () => {
    const line = 'This is a simple greeting, no tools needed.';
    expect([...line.matchAll(THINK_HIGHLIGHT)]).toHaveLength(0);
  });

  it('matches URLs whole (not just their path tail) and bare numbers', () => {
    const line = 'fetch https://griphubrouter.web.id/v1 then wait 30 seconds';
    const hits = [...line.matchAll(THINK_HIGHLIGHT)].map((m) => m[0]);
    expect(hits).toEqual(['https://griphubrouter.web.id/v1', '30']);
  });

  it('preserves full line content when styling URLs and numbers', () => {
    const line = 'retry 3 times against http://localhost:8080/v1 now';
    const plain = styleThinkingLine(line).replace(/\x1b\[[0-9;]*m/g, '');
    expect(plain).toBe(line);
  });

  it('preserves the full line content when styled', () => {
    const line = 'call read_file on src/index.ts now';
    const styled = styleThinkingLine(line);
    // Strip any ANSI escape codes chalk may have emitted, then compare content.
    const plain = styled.replace(/\x1b\[[0-9;]*m/g, '');
    expect(plain).toBe(line);
  });

  it('matches a URL as its own token (not shared with path)', () => {
    const line = 'call https://griphubrouter.web.id/v1/chat to get a response';
    const hits = [...line.matchAll(THINK_HIGHLIGHT)].map((m) => m[0]);
    expect(hits).toContain('https://griphubrouter.web.id/v1/chat');
  });

  it('matches CONSTANT_CASE env-var tokens', () => {
    const line = 'set HARDREST_BASE_URL and OPENAI_API_KEY before running';
    const hits = [...line.matchAll(THINK_HIGHLIGHT)].map((m) => m[0]);
    expect(hits).toContain('HARDREST_BASE_URL');
    expect(hits).toContain('OPENAI_API_KEY');
  });

  it('matches CLI flags at token boundaries and preserves full line content', () => {
    const line = 'run npm install --save-dev -g to install globally';
    const hits = [...line.matchAll(THINK_HIGHLIGHT)].map((m) => m[0]);
    expect(hits).toContain('--save-dev');
    expect(hits).toContain('-g');
    const plain = styleThinkingLine(line).replace(/\x1b\[[0-9;]*m/g, '');
    expect(plain).toBe(line);
  });

  it('does not match flags mid-token (foo--bar must not produce a flag hit)', () => {
    const line = 'some foo--bar baz';
    const hits = [...line.matchAll(THINK_HIGHLIGHT)].map((m) => m[0]);
    expect(hits.some((h) => h.startsWith('-'))).toBe(false);
  });

  it('does not treat hyphenated prose as flags', () => {
    const line = 'this is a well-known state-of-the-art approach';
    const hits = [...line.matchAll(THINK_HIGHLIGHT)].map((m) => m[0]);
    expect(hits.some((h) => h.startsWith('-'))).toBe(false);
  });
});

describe('summarizeArgs', () => {
  it('summarizes run_command as the raw command', () => {
    expect(summarizeArgs('run_command', { command: 'npm test' })).toBe('npm test');
  });

  it('summarizes grep_search as pattern + path', () => {
    expect(summarizeArgs('grep_search', { pattern: 'foo', path: 'src' })).toBe('/foo/ in src');
  });

  it('defaults grep_search path to "." when omitted', () => {
    expect(summarizeArgs('grep_search', { pattern: 'foo' })).toBe('/foo/ in .');
  });

  it('summarizes file tools by their path', () => {
    expect(summarizeArgs('read_file', { path: 'a.ts' })).toBe('a.ts');
    expect(summarizeArgs('write_file', { path: 'b.ts', content: 'x' })).toBe('b.ts');
  });

  it('returns empty string when there is nothing useful to summarize', () => {
    expect(summarizeArgs('list_dir', undefined)).toBe('');
    expect(summarizeArgs('unknown_tool', {})).toBe('');
  });
});

import { COMMANDS, filterCommands, osc52, statusLine } from './render.js';

describe('hardrest UI helpers', () => {
  it('filters commands by prefix', () => {
    expect(filterCommands('/mo')).toEqual(['/mode', '/model']);
    expect(filterCommands('/')).toHaveLength(COMMANDS.length);
  });

  it('builds a status line', () => {
    const line = statusLine({
      model: 'gpt-6-luna',
      provider: 'GripHub Router',
      totalTokens: 1234,
      durationMs: 2400,
      bypass: false
    });
    expect(line).toContain('gpt-6-luna');
    expect(line).toContain('1234 tokens');
    expect(line).toContain('2.4s');
    expect(line).toContain('ask');
  });

  it('encodes OSC 52 clipboard text', () => {
    expect(osc52('halo')).toBe('\x1b]52;c;aGFsbw==\x07');
  });
});

import { renderMarkdown } from './render.js';

describe('markdown render', () => {
  it('renders headings, code fences, and lists', () => {
    const out = renderMarkdown('# Title\n\n- one\n- two\n\n```ts\nconst x = 1;\n```');
    const plain = out.replace(/\x1b\[[0-9;]*m/g, '');
    expect(plain).toContain('Title');
    expect(plain).toContain('• one');
    expect(plain).toContain('```ts');
    expect(plain).toContain('const x = 1;');
  });
});
