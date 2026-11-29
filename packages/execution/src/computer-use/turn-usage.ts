import type { ExecutionTurnUsage } from './types/execution-turn';

/** The usage block of a reply, as both the beta and the stable Messages API shape it. */
interface ReportedUsage {
  readonly input_tokens?: number;
  readonly output_tokens?: number;
  readonly cache_read_input_tokens?: number | null;
  readonly cache_creation_input_tokens?: number | null;
}

/** The context-management block of a reply, present only when the request asked for an edit. */
interface ReportedContextManagement {
  readonly applied_edits?: readonly { readonly cleared_input_tokens: number }[];
}

/** A reply, read only for what it cost. Both fields are optional, so a provider that omits them still works. */
interface ReportedTurn {
  readonly usage?: ReportedUsage;
  readonly context_management?: ReportedContextManagement | null;
}

/** This turn's token counts, with every missing count read as 0. */
export const turnUsageOf = (message: ReportedTurn): ExecutionTurnUsage => ({
  inputTokens: message.usage?.input_tokens ?? 0,
  outputTokens: message.usage?.output_tokens ?? 0,
  cacheReadTokens: message.usage?.cache_read_input_tokens ?? 0,
  cacheWriteTokens: message.usage?.cache_creation_input_tokens ?? 0,
  clearedTokens: (message.context_management?.applied_edits ?? []).reduce(
    (total, edit) => total + edit.cleared_input_tokens,
    0,
  ),
});
