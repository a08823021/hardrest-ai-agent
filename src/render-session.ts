import { Spinner } from './spinner.js';
import { pink, theme, styleThinkingLine, summarizeArgs } from './render.js';

// Owns the live-render state for a single agent turn: the startup spinner and
// which stream (thinking vs. answer) is currently printing, so section headers
// print exactly once per switch.
export class RenderSession {
  private spinner: Spinner | null;
  private mode: 'none' | 'thinking' | 'content' = 'none';
  private thinkBuffer = '';

  constructor() {
    this.spinner = new Spinner();
    this.spinner.start();
  }

  private stopSpinner() {
    if (this.spinner) {
      this.spinner.stop();
      this.spinner = null;
    }
  }

  // Buffer reasoning fragments and only render on complete lines, so pattern
  // highlighting sees whole words. Each printed line is indented under the header.
  thinking(text: string) {
    this.stopSpinner();
    if (this.mode !== 'thinking') {
      process.stdout.write('\n' + theme.dim('thinking'));
      this.mode = 'thinking';
    }
    this.thinkBuffer += text;
    let nl: number;
    while ((nl = this.thinkBuffer.indexOf('\n')) !== -1) {
      const line = this.thinkBuffer.slice(0, nl);
      this.thinkBuffer = this.thinkBuffer.slice(nl + 1);
      process.stdout.write('\n' + theme.accent.dim('│ ') + styleThinkingLine(line));
    }
  }

  // Emit any buffered partial last line before leaving thinking mode.
  private flushThinking() {
    if (this.thinkBuffer.length > 0) {
      process.stdout.write('\n' + theme.accent.dim('│ ') + styleThinkingLine(this.thinkBuffer));
      this.thinkBuffer = '';
    }
  }

  content(text: string) {
    this.stopSpinner();
    if (this.mode === 'thinking') this.flushThinking();
    if (this.mode !== 'content') {
      process.stdout.write('\n\n' + theme.accent.bold('◆ '));
      this.mode = 'content';
    }
    process.stdout.write(text);
  }

  toolStart(name: string, args: any) {
    this.stopSpinner();
    if (this.mode === 'thinking') this.flushThinking();
    const summary = summarizeArgs(name, args);
    process.stdout.write(
      '\n\n' +
        theme.tool('⚙ ') +
        theme.tool.bold(name) +
        (summary ? ' ' + pink(summary) : '') +
        '\n'
    );
    this.mode = 'none';
  }

  toolEnd(_name: string, result: string) {
    const snippet = result.length > 300 ? result.slice(0, 300) + ' …(truncated)' : result;
    process.stdout.write(theme.dim('  ↳ ' + snippet.replace(/\n/g, ' ')) + '\n');
    this.mode = 'none';
  }

  notice(message: string) {
    this.stopSpinner();
    process.stdout.write('\n' + theme.dim('⚠ ' + message) + '\n');
  }

  cancelled() {
    this.stopSpinner();
    if (this.mode === 'thinking') this.flushThinking();
    process.stdout.write('\n' + theme.warn('⏹ cancelled') + '\n\n');
  }

  finish() {
    this.stopSpinner();
    if (this.mode === 'thinking') this.flushThinking();
    process.stdout.write('\n\n');
  }

  error(message: string) {
    this.stopSpinner();
    console.error(theme.danger('\nAn error occurred: ' + message + '\n'));
  }
}

// Permission mode. 'ask' (default, safe): confirm every destructive tool call.
// 'bypass': auto-approve — except commands matching CATASTROPHIC, which always ask.
