import {
  createOpenRouter,
  type OpenRouterProvider,
  type OpenRouterProviderOptions,
} from '@openrouter/ai-sdk-provider';
import type { ModelCandidateConfig } from '@/lib/ai/models';

export interface OpenRouterClientConfig {
  apiKey: string;
  appUrl?: string;
  appName?: string;
  headers?: Record<string, string>;
}

/**
 * Resolve OpenRouter credentials and optional attribution headers from env.
 * Returns null when OPENROUTER_API_KEY is unset or empty.
 */
export function resolveOpenRouterConfig(
  env: NodeJS.ProcessEnv = process.env,
): OpenRouterClientConfig | null {
  const apiKey = env.OPENROUTER_API_KEY?.trim() ?? '';
  if (!apiKey) {
    return null;
  }

  const appUrl = env.OPENROUTER_APP_URL?.trim() || undefined;
  const appName = env.OPENROUTER_APP_NAME?.trim() || undefined;
  const isPublic = env.OPENROUTER_APP_PUBLIC?.trim().toLowerCase() === 'true';

  const config: OpenRouterClientConfig = { apiKey };
  if (appUrl) {
    config.appUrl = appUrl;
  }
  if (appName) {
    config.appName = appName;
  }
  if ((appUrl || appName) && !isPublic) {
    config.headers = { 'X-OpenRouter-App-Visibility': 'hidden' };
  }

  return config;
}

/**
 * Create a strict-mode OpenRouter AI SDK provider instance from env,
 * or return null when OPENROUTER_API_KEY is not configured.
 */
export function createOpenRouterClient(
  env: NodeJS.ProcessEnv = process.env,
): OpenRouterProvider | null {
  const config = resolveOpenRouterConfig(env);
  if (!config) {
    return null;
  }

  return createOpenRouter({
    apiKey: config.apiKey,
    compatibility: 'strict',
    ...(config.appUrl ? { appUrl: config.appUrl } : {}),
    ...(config.appName ? { appName: config.appName } : {}),
    ...(config.headers ? { headers: config.headers } : {}),
  });
}

/**
 * Map a model candidate's reasoning mode to OpenRouter providerOptions.
 * Returns undefined when using the model's default reasoning behavior.
 */
export function buildOpenRouterProviderOptions(
  candidate: Pick<ModelCandidateConfig, 'openRouterReasoning'>,
): { openrouter: OpenRouterProviderOptions } | undefined {
  if (candidate.openRouterReasoning === 'disabled') {
    return {
      openrouter: {
        reasoning: { enabled: false, effort: 'none', exclude: true },
      },
    };
  }

  if (candidate.openRouterReasoning === 'low') {
    return {
      openrouter: {
        reasoning: { effort: 'low', exclude: true },
      },
    };
  }

  return undefined;
}
