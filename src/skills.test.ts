import { describe, expect, it } from 'vitest';
import { BUILTIN_SKILLS, defaultSkillNames, resolveSkills, skillsPromptBlock } from './skills.js';
import { systemPromptFor } from './prompts.js';
import { mergeConfig } from './config.js';
import { withDefaultMcpServers } from './default-mcp.js';

describe('built-in skills', () => {
  it('ships bug-hunter as a default skill', () => {
    expect(defaultSkillNames()).toContain('bug-hunter');
    const skill = BUILTIN_SKILLS.find((s) => s.name === 'bug-hunter');
    expect(skill?.content).toContain('cve_lookup');
    expect(skill?.content).toContain('mcp__bug-hunter__');
  });

  it('loads default skills into coding posture, not raw', () => {
    const identity = { model: 'm', provider: 'p' };
    expect(systemPromptFor('coding', identity)).toContain('Skill: bug-hunter');
    expect(systemPromptFor('raw', identity)).not.toContain('Skill: bug-hunter');
  });

  it('bug-hunter posture always carries the skill', () => {
    const prompt = systemPromptFor('bug-hunter', { model: 'm', provider: 'p' }, []);
    expect(prompt).toContain('Skill: bug-hunter');
  });

  it('empty selection disables default skills in coding posture', () => {
    const prompt = systemPromptFor('coding', { model: 'm', provider: 'p' }, []);
    expect(prompt).not.toContain('Skill: bug-hunter');
    expect(skillsPromptBlock([])).toBe('');
    expect(resolveSkills(['nope'])).toEqual([]);
  });

  it('config defaults to bug-hunter skill and honors env', () => {
    expect(mergeConfig({}, {}, {} as any).skills).toEqual(['bug-hunter']);
    expect(mergeConfig({}, {}, { HARDREST_SKILLS: 'none' } as any).skills).toEqual([]);
    expect(mergeConfig({ skills: [] }, {}, {} as any).skills).toEqual([]);
    expect(mergeConfig({}, {}, { HARDREST_POSTURE: 'bug-hunter' } as any).posture).toBe(
      'bug-hunter'
    );
    expect(mergeConfig({ posture: 'nonsense' }, {}, {} as any).posture).toBe('coding');
  });

  it('default MCP server yields to user config and missing binary', () => {
    const user = { 'bug-hunter': { command: '/mine', args: [] } };
    expect(withDefaultMcpServers(user, {} as any, '/nonexistent-home')).toBe(user);
    expect(withDefaultMcpServers({}, { PATH: '' } as any, '/nonexistent-home')).toEqual({});
    const merged = withDefaultMcpServers(
      {},
      { BUG_HUNTER_MCP_BIN: process.execPath, PATH: '' } as any,
      '/nonexistent-home'
    );
    expect(merged['bug-hunter'].command).toBe(process.execPath);
  });
});
