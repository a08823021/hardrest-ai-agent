export type ProviderKind = 'griphub' | 'openai-compatible';

export interface ProviderProfile {
  kind: ProviderKind;
  label: string;
  baseUrl: string;
  model: string;
  local: boolean;
  requiresApiKey: boolean;
  includeStreamUsage: boolean;
  tested: boolean;
  contextTokens: number;
}

/**
 * Parses and validates a provider base URL.
 *
 * @param raw - The provider base URL to parse
 * @returns The parsed URL
 * @throws An error if `raw` is invalid or uses a protocol other than HTTP or HTTPS
 */
function parsedUrl(raw: string): URL {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new Error('only http and https are supported');
    }
    return url;
  } catch (error: any) {
    throw new Error(`Invalid provider base URL ${JSON.stringify(raw)}: ${error.message}`);
  }
}

/**
 * Determines whether a hostname identifies the local machine.
 *
 * @param hostname - The hostname to classify.
 * @returns `true` if the hostname is `localhost`, `127.0.0.1`, or `::1`, `false` otherwise.
 */
function isLocalHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return host === 'localhost' || host === '127.0.0.1' || host === '::1';
}

/**
 * Resolves a provider configuration from an endpoint URL and model name.
 *
 * @param baseUrl - The provider endpoint URL.
 * @param model - The model identifier used by the provider.
 * @param contextOverride - The context-token limit to use instead of the provider default.
 * @returns A classified provider profile with endpoint capabilities and context-token settings.
 */
export function resolveProviderProfile(
  baseUrl: string,
  model: string,
  contextOverride?: number
): ProviderProfile {
  const url = parsedUrl(baseUrl);
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  const griphub = host === 'griphubrouter.web.id';
  const local = isLocalHost(host);

  if (griphub) {
    if (url.protocol !== 'https:') {
      throw new Error(
        `Invalid GripHub Router base URL ${JSON.stringify(baseUrl)}: HTTPS is required`
      );
    }
    return {
      kind: 'griphub',
      label: 'GripHub Router',
      baseUrl: url.toString().replace(/\/$/, ''),
      model,
      local: false,
      requiresApiKey: true,
      includeStreamUsage: true,
      tested: true,
      contextTokens: contextOverride ?? 128000
    };
  }

  return {
    kind: 'openai-compatible',
    label: local ? 'Local OpenAI-compatible endpoint' : 'OpenAI-compatible endpoint',
    baseUrl: url.toString().replace(/\/$/, ''),
    model,
    local,
    requiresApiKey: !local,
    includeStreamUsage: false,
    tested: false,
    contextTokens: contextOverride ?? 32768
  };
}

/**
 * Generates a disclosure describing the provider endpoint and verification status.
 *
 * @param profile - The provider profile to describe.
 * @returns A disclosure identifying the endpoint as local or remote.
 */
export function providerDisclosure(profile: ProviderProfile): string {
  if (profile.local) return `${profile.label} · local endpoint · unverified profile`;
  if (profile.tested)
    return `${profile.label} · remote provider receives prompts/tool results · live tested profile`;
  return `${profile.label} · remote provider receives prompts/tool results · unverified live profile`;
}
