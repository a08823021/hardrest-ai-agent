// Full-screen TUI layout for hardrest. No new dependency: ANSI escapes,
// raw stdin keys, and a pure frame builder that tests can verify.
//
// Layout, top to bottom:
//   header bar      hardrest · model · provider · workspace
//   transcript      scrollable conversation area
//   hint line       command completion or key help
//   status bar      mode · tokens · round · mcp
//   input line      prompt + editable text
//
// The classic readline UI stays the default. Enable with --tui or
// HARDREST_TUI=1. NO_COLOR / HARDREST_PLAIN still apply to colors.

const ANSI_PATTERN = /\x1b\[[0-9;]*m/g;

export function stripAnsi(text: string): string {
  return text.replace(ANSI_PATTERN, '');
}

export function visibleWidth(text: string): number {
  return [...stripAnsi(text)].length;
}

export function wrapLine(text: string, width: number): string[] {
  if (width < 8) width = 8;
  const plain = stripAnsi(text);
  if (plain.length <= width) return [text];
  const rows: string[] = [];
  let rest = plain;
  while (rest.length > width) {
    let cut = rest.lastIndexOf(' ', width);
    if (cut < Math.floor(width / 3)) cut = width;
    rows.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  if (rest) rows.push(rest);
  return rows.length ? rows : [''];
}

export interface FrameInput {
  width: number;
  height: number;
  header: string;
  transcript: string[];
  scroll: number; // lines scrolled up from the bottom
  hint: string;
  status: string;
  input: string;
  prompt: string;
  busy: boolean;
}

export function buildFrame(frame: FrameInput): string[] {
  const width = Math.max(20, frame.width);
  const height = Math.max(8, frame.height);
  const bodyHeight = height - 4; // header, hint, status, input

  const wrapped: string[] = [];
  for (const line of frame.transcript) wrapped.push(...wrapLine(line, width));

  const maxScroll = Math.max(0, wrapped.length - bodyHeight);
  const scroll = Math.min(Math.max(0, frame.scroll), maxScroll);
  const end = wrapped.length - scroll;
  const start = Math.max(0, end - bodyHeight);
  const body = wrapped.slice(start, end);
  while (body.length < bodyHeight) body.unshift('');

  const scrollMark = scroll > 0 ? ` [scrolled +${scroll}, PgDn to return]` : '';
  const lines = [
    truncate(frame.header, width),
    ...body.map((line) => truncate(line, width)),
    truncate(frame.hint + scrollMark, width),
    truncate(frame.status, width),
    truncate(frame.prompt + frame.input + (frame.busy ? ' …' : ''), width)
  ];
  return lines.slice(0, height);
}

function truncate(text: string, width: number): string {
  const plain = stripAnsi(text);
  if (plain.length <= width) return text;
  return plain.slice(0, Math.max(0, width - 1)) + '…';
}

export interface InputState {
  text: string;
  cursor: number;
  history: string[];
  historyIndex: number; // -1 = current draft
  draft: string;
}

export function newInputState(): InputState {
  return { text: '', cursor: 0, history: [], historyIndex: -1, draft: '' };
}

export type KeyAction =
  | { type: 'none' }
  | { type: 'submit'; line: string }
  | { type: 'cancel' }
  | { type: 'scroll'; delta: number }
  | { type: 'clear' };

export function applyKey(state: InputState, key: string): KeyAction {
  if (key === '\r' || key === '\n') {
    const line = state.text;
    if (line.trim()) state.history.push(line);
    state.text = '';
    state.cursor = 0;
    state.historyIndex = -1;
    state.draft = '';
    return { type: 'submit', line };
  }
  if (key === '\x03') return { type: 'cancel' }; // Ctrl+C
  if (key === '\x0c') return { type: 'clear' }; // Ctrl+L
  if (key === '\x1b[5~') return { type: 'scroll', delta: 10 }; // PgUp
  if (key === '\x1b[6~') return { type: 'scroll', delta: -10 }; // PgDn
  if (key === '\x7f' || key === '\b') {
    if (state.cursor > 0) {
      state.text = state.text.slice(0, state.cursor - 1) + state.text.slice(state.cursor);
      state.cursor--;
    }
    return { type: 'none' };
  }
  if (key === '\x1b[3~') {
    state.text = state.text.slice(0, state.cursor) + state.text.slice(state.cursor + 1);
    return { type: 'none' };
  }
  if (key === '\x1b[D') {
    state.cursor = Math.max(0, state.cursor - 1);
    return { type: 'none' };
  }
  if (key === '\x1b[C') {
    state.cursor = Math.min(state.text.length, state.cursor + 1);
    return { type: 'none' };
  }
  if (key === '\x01') {
    state.cursor = 0;
    return { type: 'none' };
  }
  if (key === '\x05') {
    state.cursor = state.text.length;
    return { type: 'none' };
  }
  if (key === '\x1b[A') {
    if (state.history.length === 0) return { type: 'none' };
    if (state.historyIndex === -1) {
      state.draft = state.text;
      state.historyIndex = state.history.length - 1;
    } else {
      state.historyIndex = Math.max(0, state.historyIndex - 1);
    }
    state.text = state.history[state.historyIndex];
    state.cursor = state.text.length;
    return { type: 'none' };
  }
  if (key === '\x1b[B') {
    if (state.historyIndex === -1) return { type: 'none' };
    state.historyIndex++;
    if (state.historyIndex >= state.history.length) {
      state.historyIndex = -1;
      state.text = state.draft;
    } else {
      state.text = state.history[state.historyIndex];
    }
    state.cursor = state.text.length;
    return { type: 'none' };
  }
  if (key.startsWith('\x1b')) return { type: 'none' };
  // Printable text, including pasted chunks.
  const printable = [...key].filter((ch) => ch >= ' ' && ch !== '\x7f').join('');
  if (printable) {
    state.text =
      state.text.slice(0, state.cursor) + printable + state.text.slice(state.cursor);
    state.cursor += printable.length;
    state.historyIndex = -1;
  }
  return { type: 'none' };
}

export interface TuiOptions {
  header: () => string;
  status: () => string;
  prompt: () => string;
  hint: (input: string) => string;
  onSubmit: (line: string) => Promise<void>;
  onCancel: () => void;
}

export class TuiSession {
  private transcript: string[] = [];
  private streamBuffer = '';
  private scroll = 0;
  private input = newInputState();
  private busy = false;
  private confirmWaiter: ((choice: string) => void) | null = null;
  private active = false;
  private onData = (chunk: Buffer) => this.handleChunk(chunk.toString('utf-8'));
  private onResize = () => this.draw();

  constructor(private readonly options: TuiOptions) {}

  start(): void {
    this.active = true;
    process.stdout.write('\x1b[?1049h\x1b[?25l'); // alternate screen, hide cursor
    process.stdin.setRawMode?.(true);
    process.stdin.resume();
    process.stdin.on('data', this.onData);
    process.stdout.on('resize', this.onResize);
    this.draw();
  }

  stop(): void {
    if (!this.active) return;
    this.active = false;
    process.stdin.off('data', this.onData);
    process.stdout.off('resize', this.onResize);
    process.stdin.setRawMode?.(false);
    process.stdout.write('\x1b[?25h\x1b[?1049l');
  }

  append(text: string): void {
    this.flushStream();
    for (const line of text.split('\n')) this.transcript.push(line);
    this.scroll = 0;
    this.draw();
  }

  stream(text: string): void {
    this.streamBuffer += text;
    const parts = this.streamBuffer.split('\n');
    this.streamBuffer = parts.pop() ?? '';
    for (const line of parts) this.transcript.push(line);
    this.scroll = 0;
    this.draw();
  }

  private flushStream(): void {
    if (this.streamBuffer) {
      this.transcript.push(this.streamBuffer);
      this.streamBuffer = '';
    }
  }

  setBusy(busy: boolean): void {
    this.busy = busy;
    if (!busy) this.flushStream();
    this.draw();
  }

  clear(): void {
    this.transcript = [];
    this.streamBuffer = '';
    this.scroll = 0;
    this.draw();
  }

  confirm(): Promise<string> {
    return new Promise((resolve) => {
      this.confirmWaiter = resolve;
      this.draw();
    });
  }

  private handleChunk(chunk: string): void {
    // Split escape sequences from plain text so keys stay intact.
    const keys = chunk.match(/\x1b\[[0-9;]*~|\x1b\[[A-D]|\x1b.|[\s\S]/g) ?? [];
    for (const key of keys) this.handleKey(key);
  }

  private handleKey(key: string): void {
    if (this.confirmWaiter) {
      const choice = key.toLowerCase();
      if (['y', 'n', 'a'].includes(choice)) {
        const waiter = this.confirmWaiter;
        this.confirmWaiter = null;
        this.append(`> ${choice}`);
        waiter(choice);
      }
      return;
    }
    const action = applyKey(this.input, key);
    if (action.type === 'submit') {
      const line = action.line;
      if (line.trim()) this.append(this.options.prompt() + line);
      this.busy = true;
      this.draw();
      void this.options
        .onSubmit(line)
        .catch(() => {})
        .finally(() => {
          this.busy = false;
          this.flushStream();
          this.draw();
        });
      return;
    }
    if (action.type === 'cancel') {
      this.options.onCancel();
      this.draw();
      return;
    }
    if (action.type === 'scroll') {
      this.scroll = Math.max(0, this.scroll + action.delta);
      this.draw();
      return;
    }
    if (action.type === 'clear') {
      this.clear();
      return;
    }
    this.draw();
  }

  draw(): void {
    if (!this.active) return;
    const width = process.stdout.columns || 80;
    const height = process.stdout.rows || 24;
    const transcript = this.streamBuffer
      ? [...this.transcript, this.streamBuffer]
      : this.transcript;
    const hint = this.confirmWaiter
      ? 'Allow this action? Press y, n, or a (always this session)'
      : this.options.hint(this.input.text);
    const lines = buildFrame({
      width,
      height,
      header: this.options.header(),
      transcript,
      scroll: this.scroll,
      hint,
      status: this.options.status(),
      input: this.input.text,
      prompt: this.options.prompt(),
      busy: this.busy
    });
    process.stdout.write('\x1b[H' + lines.map((line) => '\x1b[2K' + line).join('\r\n'));
  }
}
