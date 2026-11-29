import type { ExecutionProvider, ExecutionProviderName } from '@agentcores/agent-core';
import type { ComputerUseProviderOptions } from './computer-use-provider-options';
import { createComputerUseProvider } from './create-computer-use-provider';
import type { ExecutionProviderOptions } from './execution-provider-options';
import { createLocalComputerUseProvider } from './local-llm/create-local-computer-use-provider';
import { createMuseComputerUseProvider } from './muse/create-muse-computer-use-provider';

const BUILDERS: Record<ExecutionProviderName, (options: ComputerUseProviderOptions) => ExecutionProvider> = {
  anthropic: createComputerUseProvider,
  muse: createMuseComputerUseProvider,
  local: createLocalComputerUseProvider,
};

/**
 * Builds the ExecutionProvider for `options.providerName`, wired to the real Mac display and input.
 * This is the entry point the backend uses; each vendor keeps its own loop behind the same interface.
 */
export function createExecutionProvider({ providerName, ...options }: ExecutionProviderOptions): ExecutionProvider {
  return BUILDERS[providerName](options);
}
