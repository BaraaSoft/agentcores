import type { ActionGuard } from './actions/action-guard';
import type { ExecutionTurn } from './computer-use/types/execution-turn';

/**
 * What the backend passes in to get an ExecutionProvider. Only `apiKey` and `modelId` are required,
 * and `apiKey` is empty for a provider the owner hosts themselves.
 */
export interface ComputerUseProviderOptions {
  readonly apiKey: string;
  readonly modelId: string;
  /** Where the model is served. Only a self-hosted provider reads it; the others have a fixed endpoint. */
  readonly baseUrl?: string;
  /** How long one request may take. A local model is slow, so it overrides the SDK's default. */
  readonly requestTimeoutMs?: number;
  /**
   * Whether the model may think before it answers. Only a self-hosted provider reads it, because only there
   * does the thinking cost the owner's own seconds. It defaults to off.
   */
  readonly isThinkingEnabled?: boolean;
  /**
   * The context window the served model was started with. Only a self-hosted provider reads it, because only
   * there does an oversized prompt come back as an error rather than being trimmed for us.
   */
  readonly contextSize?: number;
  readonly maxTokens?: number;
  readonly maxScreenshotWidth?: number;
  readonly maxScreenshotHeight?: number;
  readonly settleDelayMs?: number;
  readonly guard?: ActionGuard;
  readonly onTurn?: (turn: ExecutionTurn) => void;
}
