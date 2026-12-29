import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOpenRouterProviderOptions,
  createOpenRouterClient,
  resolveOpenRouterConfig,
  type OpenRouterClientConfig,
} from '@/lib/ai/openrouter';

function envOf(vars: Record<string, string | undefined> = {}): NodeJS.ProcessEnv {
  return { NODE_ENV: 'test', ...vars };
}

describe('resolveOpenRouterConfig & createOpenRouterClient', () => {
  it('returns null when OPENROUTER_API_KEY is unset or whitespace-only', () => {
    assert.equal(resolveOpenRouterConfig(envOf()), null);
    assert.equal(resolveOpenRouterConfig(envOf({ OPENROUTER_API_KEY: '' })), null);
    assert.equal(resolveOpenRouterConfig(envOf({ OPENROUTER_API_KEY: '   \t\n ' })), null);

    assert.equal(createOpenRouterClient(envOf()), null);
    assert.equal(createOpenRouterClient(envOf({ OPENROUTER_API_KEY: '   ' })), null);
  });

  it('omits appUrl, appName, and headers when no attribution env vars are set', () => {
    const env = envOf({ OPENROUTER_API_KEY: '  sk-or-test-key  ' });
    const config: OpenRouterClientConfig | null = resolveOpenRouterConfig(env);

    assert.deepEqual(config, { apiKey: 'sk-or-test-key' });
    assert.equal(Object.hasOwn(config, 'appUrl'), false);
    assert.equal(Object.hasOwn(config, 'appName'), false);
    assert.equal(Object.hasOwn(config, 'headers'), false);

    const client = createOpenRouterClient(env);
    assert.ok(client !== null);
    assert.equal(typeof client.chat, 'function');
  });

  it('sets X-OpenRouter-App-Visibility: hidden when attribution is set and OPENROUTER_APP_PUBLIC is unset or false', () => {
    const unsetPublic = resolveOpenRouterConfig(
      envOf({
        OPENROUTER_API_KEY: 'sk-or-test',
        OPENROUTER_APP_URL: ' https://atlasiq.example ',
        OPENROUTER_APP_NAME: ' AtlasIQ ',
      })
    );
    assert.deepEqual(unsetPublic, {
      apiKey: 'sk-or-test',
      appUrl: 'https://atlasiq.example',
      appName: 'AtlasIQ',
      headers: { 'X-OpenRouter-App-Visibility': 'hidden' },
    });

    const falsePublic = resolveOpenRouterConfig(
      envOf({
        OPENROUTER_API_KEY: 'sk-or-test',
        OPENROUTER_APP_URL: 'https://atlasiq.example',
        OPENROUTER_APP_PUBLIC: 'false',
      })
    );
    assert.deepEqual(falsePublic, {
      apiKey: 'sk-or-test',
      appUrl: 'https://atlasiq.example',
      headers: { 'X-OpenRouter-App-Visibility': 'hidden' },
    });

    const appNameOnly = resolveOpenRouterConfig(
      envOf({
        OPENROUTER_API_KEY: 'sk-or-test',
        OPENROUTER_APP_NAME: 'AtlasIQ',
        OPENROUTER_APP_PUBLIC: 'FALSE',
      })
    );
    assert.deepEqual(appNameOnly, {
      apiKey: 'sk-or-test',
      appName: 'AtlasIQ',
      headers: { 'X-OpenRouter-App-Visibility': 'hidden' },
    });

    const client = createOpenRouterClient(
      envOf({
        OPENROUTER_API_KEY: 'sk-or-test',
        OPENROUTER_APP_URL: 'https://atlasiq.example',
        OPENROUTER_APP_NAME: 'AtlasIQ',
      })
    );
    assert.ok(client !== null);
    assert.equal(typeof client.chat, 'function');
  });

  it('omits X-OpenRouter-App-Visibility header when OPENROUTER_APP_PUBLIC is true', () => {
    const config: OpenRouterClientConfig | null = resolveOpenRouterConfig(
      envOf({
        OPENROUTER_API_KEY: 'sk-or-test',
        OPENROUTER_APP_URL: 'https://atlasiq.example',
        OPENROUTER_APP_NAME: 'AtlasIQ',
        OPENROUTER_APP_PUBLIC: 'true',
      })
    );
    assert.deepEqual(config, {
      apiKey: 'sk-or-test',
      appUrl: 'https://atlasiq.example',
      appName: 'AtlasIQ',
    });
    assert.equal(Object.hasOwn(config, 'headers'), false);

    const upperCase: OpenRouterClientConfig | null = resolveOpenRouterConfig(
      envOf({
        OPENROUTER_API_KEY: 'sk-or-test',
        OPENROUTER_APP_URL: 'https://atlasiq.example',
        OPENROUTER_APP_PUBLIC: ' TRUE ',
      })
    );
    assert.ok(upperCase !== null);
    assert.equal(upperCase.headers, undefined);
  });
});

describe('buildOpenRouterProviderOptions', () => {
  it('maps disabled reasoning to enabled: false, effort: none, exclude: true', () => {
    assert.deepEqual(
      buildOpenRouterProviderOptions({ openRouterReasoning: 'disabled' }),
      {
        openrouter: {
          reasoning: { enabled: false, effort: 'none', exclude: true },
        },
      }
    );
  });

  it('maps low reasoning to effort: low, exclude: true', () => {
    assert.deepEqual(
      buildOpenRouterProviderOptions({ openRouterReasoning: 'low' }),
      {
        openrouter: {
          reasoning: { effort: 'low', exclude: true },
        },
      }
    );
  });

  it('returns undefined for default and undefined reasoning modes', () => {
    assert.equal(
      buildOpenRouterProviderOptions({ openRouterReasoning: 'default' }),
      undefined
    );
    assert.equal(
      buildOpenRouterProviderOptions({ openRouterReasoning: undefined }),
      undefined
    );
  });
});
