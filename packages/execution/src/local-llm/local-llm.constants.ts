/**
 * The sizes the local loop runs on. They belong together because they all divide one budget: the context
 * window. Every turn the server sees holds the two prompts, the history the loop has not trimmed yet, the
 * tool schemas, and the room reserved for the reply. Change one and the others have less to work with, so
 * they are set here rather than left to the owner of a provider or to the environment.
 *
 * None of these apply to a hosted model. A hosted provider has its own window and bills per token, so it
 * reads nothing from this file.
 */

/** The window to assume when the owner does not say. It is what a 27B vision model fits on a 16 GB card. */
export const DEFAULT_CONTEXT_SIZE = 16_384;

/**
 * Most the model may write in one turn, and so how much of the window the loop holds back for it.
 *
 * Most replies are a few tool calls worth a few hundred tokens, but a task report that quotes what the
 * model read runs far longer. A reply cut off part way is not a short answer: the server rejects the whole
 * call as malformed JSON, and the Task dies with its work already done. One measured run was cut at about
 * 670 tokens of arguments, so this leaves three times that.
 */
export const DEFAULT_MAX_TOKENS = 2048;

/** What one picture costs a server. Measured on llama.cpp at `--image-min-tokens 1024`: 1,081 tokens. */
export const IMAGE_TOKENS = 1100;

/** The system prompt and the task prompt, which carry the objective and so outlive every trim. */
export const PROMPTS_KEPT = 2;

/** How much one trim frees, so the server reuses its cached prefix for several turns between trims. */
export const CLEAR_AT_LEAST = 4096;
