import { describe, expect, it } from 'vitest';
import { HardrestAgent, VeniceAgent } from './agent.js';
import type { AgentEvent } from './events.js';

describe('agent events', () => {
  it('keeps the legacy VeniceAgent alias', () => {
    expect(VeniceAgent).toBe(HardrestAgent);
  });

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
