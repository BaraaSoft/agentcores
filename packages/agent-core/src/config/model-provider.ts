/**
 * Who serves a model: Anthropic (Claude) or Meta (Muse, through its Anthropic-compatible Messages API).
 * Every package reads providers from here, so adding one is a change to this file plus its builders.
 */
export const MODEL_PROVIDERS = ['anthropic', 'muse'] as const;

export type ModelProvider = (typeof MODEL_PROVIDERS)[number];

/**
 * Who can serve the execution layer. `local` is a model the owner runs on their own machine, behind an
 * OpenAI-compatible server such as Docker Model Runner. It is not offered for reasoning, because planning and
 * judgement need a frontier model, and a 4B to 8B model on screen is already the limit of what fits in memory.
 */
export const EXECUTION_PROVIDERS = [...MODEL_PROVIDERS, 'local'] as const;

export type ExecutionProviderName = (typeof EXECUTION_PROVIDERS)[number];

/** The provider a layer runs when its `*_PROVIDER` env var is not set. */
export const DEFAULT_MODEL_PROVIDER: ModelProvider = 'anthropic';

/** Where a local server listens when `EXECUTION_BASE_URL` is not set: Docker Model Runner's OpenAI endpoint. */
export const DEFAULT_LOCAL_BASE_URL = 'http://localhost:12434/engines/v1';

export interface ModelProviderInfo {
  /** The name people see, for example in `agentcores init`. */
  readonly label: string;
  /** The env var that holds the provider's API key, or null when the provider needs no key. */
  readonly apiKeyEnv: string | null;
  /**
   * The model each kind of layer runs when its `*_MODEL_ID` env var is not set. A provider that only serves
   * execution names the reasoning model the planning layers keep, because it serves none of its own.
   */
  readonly defaultModelIds: { readonly reasoning?: string; readonly execution: string };
}

/**
 * `as const satisfies` rather than a plain annotation, so each provider keeps its own `apiKeyEnv` type.
 * Code that indexes by `ModelProvider` then reads a string, and only `local` reads null.
 */
export const MODEL_PROVIDER_INFO = {
  anthropic: {
    label: 'Anthropic Claude',
    apiKeyEnv: 'ANTHROPIC_API_KEY',
    defaultModelIds: { reasoning: 'claude-opus-5-5', execution: 'claude-sonnet-5-5' },
  },
  muse: {
    label: 'Meta Muse',
    apiKeyEnv: 'META_API_KEY',
    defaultModelIds: { reasoning: 'muse-wonder-1.0', execution: 'muse-wonder-1.0' },
  },
  local: {
    label: 'A local model',
    apiKeyEnv: null,
    defaultModelIds: { reasoning: 'claude-opus-5-5', execution: 'ai/qwen3-vl:8B-UD-Q4_K_XL' },
  },
} as const satisfies Readonly<Record<ExecutionProviderName, ModelProviderInfo>>;
