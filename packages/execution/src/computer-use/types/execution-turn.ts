import type { SteeringLog } from '../../steering/steering-log';

/**
 * One model turn of a task, as text: what the model said and which tools it called.
 * Screenshots are never included, and the task's secrets are redacted.
 */
export interface ExecutionTurn {
  /** 1-based turn number within the task. */
  readonly turn: number;
  /** All text the model wrote this turn. */
  readonly text: string;
  /** Each tool call as `name {input JSON}`, in order. */
  readonly toolCalls: readonly string[];
  /** What this turn cost in tokens. */
  readonly usage: ExecutionTurnUsage;
  /**
   * What the loop's steering made of this turn, when it found the model repeating itself. Absent on a turn
   * that repeated nothing, and on a provider whose loop has no steering.
   */
  readonly steering?: SteeringLog;
}

/**
 * The token counts the model reported for one turn. A count the model does not report reads as 0,
 * so a provider that gives no usage still produces a well-formed turn.
 */
export interface ExecutionTurnUsage {
  /** Prompt tokens billed at the full rate, so the part the cache did not cover. */
  readonly inputTokens: number;
  /** Tokens the model wrote. */
  readonly outputTokens: number;
  /** Prompt tokens served from the cache, billed at 10% of the input rate. */
  readonly cacheReadTokens: number;
  /** Prompt tokens written into the cache, billed at 125% of the input rate. */
  readonly cacheWriteTokens: number;
  /** Prompt tokens the API's context management dropped before this turn. */
  readonly clearedTokens: number;
}
