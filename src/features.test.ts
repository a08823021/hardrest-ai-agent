import { describe, expect, it } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { HardrestAgent } from './agent.js';
import { saveSession, searchSessions } from './session.js';

describe('plan mode', () => {
  it('denies destructive tools as NOT APPLIED', async () => {
    const agent = new HardrestAgent({ apiKey: 'test' });
    agent.setReadOnly(true);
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
              function: {
                name: 'write_file',
                arguments: JSON.stringify({ path: 'x.txt', content: 'y' })
              }
            }
          ],
          aborted: false
        };
      }
      return { content: 'plan only', assembledToolCalls: [], aborted: false };
    };
    await agent.chat('change it');
    const toolMsg = agent.getHistory().find((m: any) => m.role === 'tool');
    expect(toolMsg.content).toContain('NOT APPLIED');
    expect(toolMsg.content).toContain('plan mode');
  });
});

describe('session search', () => {
  it('finds matching session text', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hardrest-search-'));
    saveSession(
      'alpha',
      {
        model: 'gpt-6-luna',
        posture: 'coding',
        messages: [{ role: 'user', content: 'fix the zebra bug please' }]
      },
      dir
    );
    const hits = searchSessions('zebra', dir);
    expect(hits).toHaveLength(1);
    expect(hits[0].name).toBe('alpha');
    expect(hits[0].snippet).toContain('zebra');
    expect(searchSessions('missing', dir)).toEqual([]);
  });
});

describe('image input', () => {
  it('sends image content parts', async () => {
    const agent = new HardrestAgent({ apiKey: 'test' });
    (agent as any).runRound = async () => ({
      content: 'seen',
      assembledToolCalls: [],
      aborted: false
    });
    const out = await agent.chatWithImage('what is this?', 'data:image/png;base64,AAAA');
    expect(out).toBe('seen');
    const userMsg = agent.getHistory().find((m: any) => m.role === 'user');
    expect(Array.isArray(userMsg.content)).toBe(true);
    expect(userMsg.content[1].type).toBe('image_url');
  });
});
