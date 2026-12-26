import { describe, expect, it } from 'vitest';
import { HardrestAgent } from './agent.js';
import type { AgentEvent } from './events.js';

describe('agent events', () => {
  it('defaults to GripHub Router and gpt-6-luna', () => {
    const agent = new HardrestAgent({ apiKey: 'test' });
    expect(agent.getModel()).toBe('gpt-6-luna');
    expect(agent.getProviderProfile().kind).toBe('griphub');
  });

  it('emits turn and round events', async () => {
    const events: AgentEvent[] = [];
    const agent = new HardrestAgent({
      apiKey: 'test',
      onEvent: (event) => events.push(event)
    });
    (agent as any).runRound = async () => ({
      content: 'done',
      assembledToolCalls: [],
      aborted: false
    });
    const out = await agent.chat('hello');
    expect(out).toBe('done');
    expect(events.map((e) => e.type)).toEqual(['turn-start', 'round-start', 'turn-end']);
  });

  it('marks denied mutations as NOT APPLIED', async () => {
    const agent = new HardrestAgent({
      apiKey: 'test',
      onConfirm: async () => false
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
                name: 'write_file',
                arguments: JSON.stringify({ path: 'x.txt', content: 'y' })
              }
            }
          ],
          aborted: false
        };
      }
      return { content: 'ok', assembledToolCalls: [], aborted: false };
    };
    await agent.chat('write it');
    const toolMsg = agent.getHistory().find((m: any) => m.role === 'tool');
    expect(toolMsg.content).toContain('NOT APPLIED');
  });
});

describe('parallel read-only tools', () => {
  it('runs a read-only batch and keeps call order', async () => {
    const agent = new HardrestAgent({ apiKey: 'test' });
    let calls = 0;
    (agent as any).runRound = async () => {
      calls++;
      if (calls === 1) {
        return {
          content: '',
          assembledToolCalls: [
            {
              id: 'c1',
              type: 'function',
              function: { name: 'list_dir', arguments: '{"path":"."}' }
            },
            {
              id: 'c2',
              type: 'function',
              function: { name: 'read_file', arguments: '{"path":"package.json"}' }
            },
            {
              id: 'c3',
              type: 'function',
              function: { name: 'grep_search', arguments: '{"pattern":"hardrest","path":"src"}' }
            }
          ],
          aborted: false
        };
      }
      return { content: 'done', assembledToolCalls: [], aborted: false };
    };
    const out = await agent.chat('inspect');
    expect(out).toBe('done');
    const toolMsgs = agent.getHistory().filter((m: any) => m.role === 'tool');
    expect(toolMsgs.map((m: any) => m.tool_call_id)).toEqual(['c1', 'c2', 'c3']);
    expect(toolMsgs[1].content).toContain('hardrest-ai-agent');
  });
});
