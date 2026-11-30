import type OpenAI from 'openai';

type Message = OpenAI.Chat.Completions.ChatCompletionMessageParam;

/**
 * What one message costs beyond its content: the role, the delimiters, and the end marker the chat template
 * writes around it.
 */
const MESSAGE_OVERHEAD = 8;

/**
 * How many characters of text one token holds. English averages about four, so counting on three and a half
 * leaves the estimate a little high. That is the safe direction: an estimate under the truth trims too late,
 * and the server answers the oversized prompt with an error rather than trimming it itself.
 *
 * Checked against llama.cpp serving Qwen3.8: on a history of four turns and four screenshots the server
 * counted 6,302 tokens, and this estimate came to 6,495, which is 3% high.
 */
const CHARS_PER_TOKEN = 3.5;

/** What the window may spend, in tokens. */
export interface WindowLimits {
  /** The server's context window. It refuses a larger prompt outright, so the prompt has to stay under it. */
  readonly size: number;
  /** Tokens held back for the model's reply, which the server counts against the same window. */
  readonly reserved: number;
  /** Tokens the request carries outside its messages, which is the tool schemas sent with every turn. */
  readonly fixed: number;
  /**
   * How much one trim frees. Trimming moves the start of the prompt, and a server that caches the prompt
   * prefix then has to read the whole thing again, so each trim buys several turns before the next one.
   */
  readonly clearAtLeast: number;
  /** What one picture costs. A server charges a flat rate per picture, whatever the size it was sent at. */
  readonly imageTokens: number;
  /** How many messages at the front never go. For this loop that is the system prompt and the task prompt. */
  readonly keep: number;
}

/**
 * Keeps a chat history inside a model server's context window.
 *
 * A hosted API trims the history for you. A local server does not: it answers a prompt larger than its window
 * with `400 exceeds the available context size`, and the task dies. So the trimming happens here, and the
 * caller hands over its whole history and sends back whatever comes out.
 *
 * It drops oldest first, and it drops everything alike: text, tool calls, tool results, and screenshots. Only
 * the first `keep` messages are safe, because they carry the objective the task is still working towards.
 *
 * A trim frees `clearAtLeast` tokens rather than only what the next turn needs. That is what keeps it cheap.
 * Trimming on every turn would move the start of the prompt on every turn, and the server would re-read the
 * whole prompt each time instead of reusing the part it already holds.
 */
export class ContextWindow {
  /** Where the live history starts. It only ever moves forward, so a trim is never undone. */
  private start: number;

  constructor(private readonly limits: WindowLimits) {
    this.start = limits.keep;
  }

  /** The history to send: the same messages, less however many old ones no longer fit. */
  fit(messages: readonly Message[]): Message[] {
    this.trim(messages);
    return [...messages.slice(0, this.limits.keep), ...messages.slice(this.start)];
  }

  /** What the next request costs the server, so a caller can check it against the count the server returns. */
  estimate(messages: readonly Message[]): number {
    return this.fit(messages).reduce((total, message) => total + tokensOf(message, this.limits.imageTokens), this.limits.fixed);
  }

  private trim(messages: readonly Message[]): void {
    this.start = Math.min(this.start, messages.length);
    let total = this.costOf(messages);
    if (total + this.limits.reserved <= this.limits.size) return;

    const target = this.limits.size - this.limits.reserved - this.limits.clearAtLeast;
    // The newest message is what the model has to answer, so it stays however large the history has grown.
    while (total > target && this.start < messages.length - 1) {
      total -= tokensOf(messages[this.start], this.limits.imageTokens);
      this.start += 1;
    }
    // A tool result with no call above it is a broken history, so the cut lands past the whole exchange.
    while (this.start < messages.length - 1 && messages[this.start].role === 'tool') {
      total -= tokensOf(messages[this.start], this.limits.imageTokens);
      this.start += 1;
    }
  }

  private costOf(messages: readonly Message[]): number {
    const head = messages.slice(0, this.limits.keep);
    const live = messages.slice(this.start);
    return [...head, ...live].reduce((total, message) => total + tokensOf(message, this.limits.imageTokens), this.limits.fixed);
  }
}

/** What one message costs. Text is counted from its length, and a picture at the flat rate the server charges. */
function tokensOf(message: Message, imageTokens: number): number {
  const calls = 'tool_calls' in message && message.tool_calls ? JSON.stringify(message.tool_calls).length / CHARS_PER_TOKEN : 0;
  return MESSAGE_OVERHEAD + calls + contentTokens(message.content, imageTokens);
}

function contentTokens(content: Message['content'], imageTokens: number): number {
  if (typeof content === 'string') return content.length / CHARS_PER_TOKEN;
  if (!Array.isArray(content)) return 0;
  return content.reduce((total, part) => {
    if (part.type === 'image_url') return total + imageTokens;
    if (part.type === 'text') return total + part.text.length / CHARS_PER_TOKEN;
    return total;
  }, 0);
}
