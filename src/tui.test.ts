import { describe, expect, it } from 'vitest';
import { applyKey, buildFrame, newInputState, stripAnsi, wrapLine } from './tui.js';

describe('tui layout', () => {
  it('wraps long lines at word bounds', () => {
    const rows = wrapLine('one two three four five six', 10);
    expect(rows.every((row) => row.length <= 10)).toBe(true);
    expect(rows.join(' ')).toContain('three');
  });

  it('builds a frame with exact height and fixed bars', () => {
    const lines = buildFrame({
      width: 40,
      height: 12,
      header: 'hardrest · gpt-6-luna',
      transcript: ['hello', 'world'],
      scroll: 0,
      hint: '/help for commands',
      status: 'ask · 0 tokens',
      input: 'fix the bug',
      prompt: '❯ ',
      busy: false
    });
    expect(lines).toHaveLength(12);
    expect(lines[0]).toContain('hardrest');
    expect(lines[9]).toContain('/help');
    expect(lines[10]).toContain('ask');
    expect(lines[11]).toContain('fix the bug');
    expect(lines.join('\n')).toContain('world');
  });

  it('clamps scroll to the transcript size', () => {
    const lines = buildFrame({
      width: 40,
      height: 10,
      header: 'h',
      transcript: Array.from({ length: 30 }, (_, i) => `line ${i}`),
      scroll: 999,
      hint: '',
      status: 's',
      input: '',
      prompt: '❯ ',
      busy: false
    });
    expect(lines.join('\n')).toContain('line 0');
    expect(lines.join('\n')).toContain('scrolled');
  });

  it('strips ansi for width math', () => {
    expect(stripAnsi('\x1b[31mred\x1b[0m')).toBe('red');
  });
});

describe('tui input', () => {
  it('types, deletes, and submits', () => {
    const state = newInputState();
    applyKey(state, 'h');
    applyKey(state, 'i');
    applyKey(state, 'x');
    applyKey(state, '\x7f');
    expect(state.text).toBe('hi');
    const action = applyKey(state, '\r');
    expect(action).toEqual({ type: 'submit', line: 'hi' });
    expect(state.text).toBe('');
    expect(state.history).toEqual(['hi']);
  });

  it('walks history with arrow keys', () => {
    const state = newInputState();
    applyKey(state, 'first');
    applyKey(state, '\r');
    applyKey(state, 'draft');
    applyKey(state, '\x1b[A');
    expect(state.text).toBe('first');
    applyKey(state, '\x1b[B');
    expect(state.text).toBe('draft');
  });

  it('maps control keys', () => {
    const state = newInputState();
    expect(applyKey(state, '\x03').type).toBe('cancel');
    expect(applyKey(state, '\x0c').type).toBe('clear');
    expect(applyKey(state, '\x1b[5~')).toEqual({ type: 'scroll', delta: 10 });
    expect(applyKey(state, '\x1b[6~')).toEqual({ type: 'scroll', delta: -10 });
  });

  it('edits in the middle with cursor keys', () => {
    const state = newInputState();
    applyKey(state, 'ac');
    applyKey(state, '\x1b[D');
    applyKey(state, 'b');
    expect(state.text).toBe('abc');
  });
});
