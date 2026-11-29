import type { Screenshot } from '@agentcores/agent-core';
import type OpenAI from 'openai';

type Message = OpenAI.Chat.Completions.ChatCompletionMessageParam;
type ToolMessage = OpenAI.Chat.Completions.ChatCompletionToolMessageParam;
type UserMessage = OpenAI.Chat.Completions.ChatCompletionUserMessageParam;
type ContentPart = OpenAI.Chat.Completions.ChatCompletionContentPart;

/** Screenshots older than the newest few are replaced by this text. */
const REMOVED_SCREENSHOT = 'An earlier screenshot, removed to save space.';

/** One picture a tool produced, with the label that tells the model which call it answers. */
export interface CapturedScreen {
  readonly label: string;
  readonly mediaType: Screenshot['mediaType'];
  readonly base64: string;
}

/**
 * The message history of one local task, in Chat Completions shape. Every turn adds a screenshot, so only the
 * newest `keptScreenshots` images stay; older ones become a short text. A local server allocates its whole
 * context window up front, so dropping the old pixels is what keeps a long task inside it.
 *
 * Chat Completions allows no image in a tool message, so a tool that took a picture answers with text and the
 * picture follows in a user message. That split is this class's reason to exist.
 */
export class LocalConversation {
  private readonly history: Message[];

  constructor(
    system: string,
    taskPrompt: string,
    private readonly keptScreenshots: number,
  ) {
    this.history = [
      { role: 'system', content: system },
      { role: 'user', content: taskPrompt },
    ];
  }

  /** The messages to send with the next request. */
  get messages(): readonly Message[] {
    return this.history;
  }

  /** Adds the model's turn, keeping its tool calls so the next tool messages have something to answer. */
  addModelTurn(message: OpenAI.Chat.Completions.ChatCompletionMessage): void {
    this.history.push({
      role: 'assistant',
      content: message.content,
      ...(message.tool_calls ? { tool_calls: message.tool_calls } : {}),
    });
  }

  /**
   * Answers every tool call of the last turn, then adds the pictures those tools took, then an optional note.
   * Screenshots past the newest few are dropped afterwards.
   */
  addToolResults(results: readonly ToolMessage[], screens: readonly CapturedScreen[], note?: string): void {
    this.history.push(...results);
    if (screens.length > 0) this.history.push({ role: 'user', content: screens.flatMap(asContentParts) });
    if (note !== undefined) this.history.push({ role: 'user', content: note });
    this.dropOldScreenshots();
  }

  addUserText(text: string): void {
    this.history.push({ role: 'user', content: text });
  }

  /** Adds a picture on its own, for the view of the screen the loop takes rather than one a tool call asked for. */
  addScreen(screen: CapturedScreen): void {
    this.history.push({ role: 'user', content: asContentParts(screen) });
    this.dropOldScreenshots();
  }

  /** Replaces the oldest images, in the order they were taken, until only the newest few are left. */
  private dropOldScreenshots(): void {
    const screens = this.history.filter(hasImageParts);
    let toDrop = screens.reduce((count, message) => count + imagesIn(message), 0) - this.keptScreenshots;
    for (const message of screens) {
      if (toDrop <= 0 || typeof message.content === 'string') continue;
      message.content = message.content.map((part) => {
        if (part.type !== 'image_url' || toDrop <= 0) return part;
        toDrop -= 1;
        return { type: 'text', text: REMOVED_SCREENSHOT };
      });
    }
  }
}

function asContentParts({ label, mediaType, base64 }: CapturedScreen): ContentPart[] {
  return [
    { type: 'text', text: label },
    { type: 'image_url', image_url: { url: `data:${mediaType};base64,${base64}` } },
  ];
}

function hasImageParts(message: Message): message is UserMessage {
  return message.role === 'user' && Array.isArray(message.content);
}

function imagesIn(message: UserMessage): number {
  return typeof message.content === 'string' ? 0 : message.content.filter((part) => part.type === 'image_url').length;
}
