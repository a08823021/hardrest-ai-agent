import { describe, it, expect } from 'vitest';
import { resolveProviderProfile } from './provider.js';

describe('provider profiles', () => {
  it('recognizes GripHub Router by parsed hostname, not substring', () => {
    expect(resolveProviderProfile('https://griphubrouter.web.id/v1', 'gpt-6-luna').kind).toBe(
      'griphub'
    );
    expect(resolveProviderProfile('https://griphubrouter.web.id.evil.example/v1', 'm').kind).toBe(
      'openai-compatible'
    );
  });

  it('rejects plaintext HTTP for GripHub Router', () => {
    expect(() => resolveProviderProfile('http://griphubrouter.web.id/v1', 'm')).toThrow(
      /GripHub Router.*HTTPS is required/
    );
  });

  it('allows a local endpoint without a key', () => {
    const profile = resolveProviderProfile('http://127.0.0.1:8080/v1', 'local-model');
    expect(profile.kind).toBe('openai-compatible');
    expect(profile.local).toBe(true);
    expect(profile.requiresApiKey).toBe(false);
    expect(profile.includeStreamUsage).toBe(false);
  });

  it('rejects non-http provider URLs', () => {
    expect(() => resolveProviderProfile('file:///tmp/socket', 'm')).toThrow(/http and https/);
  });
});
