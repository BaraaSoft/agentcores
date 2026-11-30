import { DEFAULT_LOCAL_BASE_URL, MODEL_PROVIDER_INFO, parseExecutionProvider } from '@agentcores/agent-core';
import { registerAs } from '@nestjs/config';

/**
 * Execution (computer use) settings. `EXECUTION_PROVIDER` picks Claude (`anthropic`, the default), Muse (`muse`),
 * or a model the owner serves themselves (`local`); only that provider's key is needed, and `local` needs none.
 * `EXECUTION_MODEL_ID` overrides the provider's default model, and `EXECUTION_BASE_URL` the local server's address.
 * `EXECUTION_THINKING=on` lets a local model reason before it answers, which only it pays for.
 * `EXECUTION_CONTEXT_SIZE` is the window the local server was started with, which the loop trims its history to.
 * It stays undefined when unset, so each provider keeps its own window rather than inheriting a local one.
 */
export const executionConfig = registerAs('execution', () => {
  const name = parseExecutionProvider('EXECUTION_PROVIDER', process.env.EXECUTION_PROVIDER);
  const { apiKeyEnv, defaultModelIds } = MODEL_PROVIDER_INFO[name];
  const apiKey = apiKeyEnv === null ? '' : (process.env[apiKeyEnv] ?? '');
  if (apiKeyEnv !== null && !apiKey) throw new Error(`${apiKeyEnv} is not set, but EXECUTION_PROVIDER is ${name}`);
  return {
    providerName: name,
    apiKey,
    baseUrl: process.env.EXECUTION_BASE_URL || DEFAULT_LOCAL_BASE_URL,
    modelId: process.env.EXECUTION_MODEL_ID || defaultModelIds.execution,
    isThinkingEnabled: (process.env.EXECUTION_THINKING || 'off').toLowerCase() === 'on',
    contextSize: process.env.EXECUTION_CONTEXT_SIZE ? Number(process.env.EXECUTION_CONTEXT_SIZE) : undefined,
    maxScreenshotWidth: Number(process.env.SCREENSHOT_MAX_WIDTH || 1280),
    maxScreenshotHeight: Number(process.env.SCREENSHOT_MAX_HEIGHT || 800),
  };
});
