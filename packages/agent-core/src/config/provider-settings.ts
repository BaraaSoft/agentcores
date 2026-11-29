import {
  DEFAULT_MODEL_PROVIDER,
  EXECUTION_PROVIDERS,
  type ExecutionProviderName,
  MODEL_PROVIDERS,
  type ModelProvider,
} from './model-provider';

/** The env vars that each pick a provider for one reasoning level. */
export const REASONING_PROVIDER_SETTINGS = [
  'REASONING_STRATEGY_PROVIDER',
  'REASONING_JOB_PROVIDER',
  'REASONING_TASK_PROVIDER',
] as const;

/** The env vars that each pick a provider: one per reasoning level, and one for execution. */
export const PROVIDER_SETTINGS = [...REASONING_PROVIDER_SETTINGS, 'EXECUTION_PROVIDER'] as const;

export type ProviderSetting = (typeof PROVIDER_SETTINGS)[number];

/** The provider that `envName` names. An empty value means the default. Throws for an unknown provider. */
export function parseModelProvider(envName: string, value: string | undefined): ModelProvider {
  return pick(envName, value, MODEL_PROVIDERS);
}

/** The execution provider that `envName` names, which may also be `local`. An empty value means the default. */
export function parseExecutionProvider(envName: string, value: string | undefined): ExecutionProviderName {
  return pick(envName, value, EXECUTION_PROVIDERS);
}

function pick<Name extends string>(envName: string, value: string | undefined, allowed: readonly Name[]): Name {
  const name = value || DEFAULT_MODEL_PROVIDER;
  const provider = allowed.find((candidate) => candidate === name);
  if (provider === undefined) throw new Error(`${envName} must be one of ${allowed.join(', ')}, not "${name}"`);
  return provider;
}
