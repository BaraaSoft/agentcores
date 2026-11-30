import type OpenAI from 'openai';

type Message = OpenAI.Chat.Completions.ChatCompletionMessageParam;
type ToolMessage = OpenAI.Chat.Completions.ChatCompletionToolMessageParam;
type ContentPart = OpenAI.Chat.Completions.ChatCompletionContentPart;

/** One picture, as a data URL carries it. */
export interface ScreenImage {
  readonly mediaType: 'image/png' | 'image/jpeg';
  readonly base64: string;
}

/** One picture the loop or a tool produced, with the label that tells the model what it shows. */
export interface CapturedScreen extends ScreenImage {
  readonly label: string;
}

/**
 * The message history of one local task, in Chat Completions shape.
 *
 * It only ever appends. Nothing here is edited or replaced once it is written, because a server that caches
 * the prompt reuses only the part that has not changed: rewriting one message in the middle throws away every
 * token after it, and the next turn pays to read them all again. Measured against llama.cpp, re-encoding one
 * old screenshot each turn dropped the prefix it could reuse to 44%, which cost about ten seconds a turn.
 *
 * Keeping the history inside the server's window is therefore somebody else's job. ContextWindow does it, by
 * dropping whole messages off the front, which leaves everything it keeps byte for byte where it was.
 *
 * Chat Completions allows no image in a tool message, so a tool that took a picture answers with text and the
 * picture follows in a user message. That split is this class's other reason to exist.
 */
export class LocalConversation {
  private readonly history: Message[];

  constructor(system: string, taskPrompt: string) {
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

  /** Answers every tool call of the last turn, then adds the pictures those tools took, then an optional note. */
  addToolResults(results: readonly ToolMessage[], screens: readonly CapturedScreen[], note?: string): void {
    this.history.push(...results);
    if (screens.length > 0) this.history.push({ role: 'user', content: screens.flatMap(asContentParts) });
    if (note !== undefined) this.history.push({ role: 'user', content: note });
  }

  addUserText(text: string): void {
    this.history.push({ role: 'user', content: text });
  }

  /** Adds a picture on its own, for the view of the screen the loop takes rather than one a tool call asked for. */
  addScreen(screen: CapturedScreen): void {
    this.history.push({ role: 'user', content: asContentParts(screen) });
  }
}

function asContentParts({ label, ...image }: CapturedScreen): ContentPart[] {
  return [
    { type: 'text', text: label },
    { type: 'image_url', image_url: { url: `data:${image.mediaType};base64,${image.base64}` } },
  ];
}
