import { describe, expect, it } from 'vitest';
import { HardrestAgent } from './agent.js';

function asyncStream(chunks: any[]) {
  return {
    async *[Symbol.asyncIterator]() {
      for (const chunk of chunks) yield chunk;
    }
  };
}

describe('reasoning runtime behavior', () => {
  it('accumulates reasoning_content exactly while streaming', async () => {
    const seen: string[] = [];
    const agent = new HardrestAgent({
      apiKey: 'test',
      contextTokens: 100000,
      onThinking: (text) => seen.push(text)
    });

    (agent as any).client.chat.completions.create = async () =>
      asyncStream([
        { choices: [{ delta: { reasoning_content: 'first ' } }] },
        { choices: [{ delta: { reasoning_content: 'second' } }] },
        { choices: [{ delta: { content: 'done' } }] }
      ]);

    const round = await (agent as any).streamOnce();

    expect(round.content).toBe('done');
    expect((agent as any).roundReasoningContent).toBe('first second');
    expect(seen.join('')).toBe('first second');
  });

  it('replays preserved reasoning_content on the next tool round', async () => {
    const agent = new HardrestAgent({ apiKey: 'test', contextTokens: 100000 });
    let calls = 0;
    let sawPreserved = false;

    (agent as any).runRound = async () => {
      calls++;
      if (calls === 1) {
        (agent as any).roundReasoningContent = 'exact preserved chain';
        return {
          content: '',
          assembledToolCalls: [
            {
              id: 'call-1',
              type: 'function',
              function: { name: 'read_file', arguments: '{not-json' }
            }
          ],
          aborted: false
        };
      }

      const sent = (agent as any).buildSentMessages();
      sawPreserved = sent.some(
        (message: any) =>
          message.role === 'assistant' &&
          message.reasoning_content === 'exact preserved chain' &&
          message.tool_calls?.[0]?.id === 'call-1'
      );
      (agent as any).roundReasoningContent = '';
      return { content: 'finished', assembledToolCalls: [], aborted: false };
    };

    await expect(agent.chat('do the task')).resolves.toBe('finished');
    expect(sawPreserved).toBe(true);
  });
});
