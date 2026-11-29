import type OpenAI from 'openai';

type Message = OpenAI.Chat.Completions.ChatCompletionMessageParam;
type ToolMessage = OpenAI.Chat.Completions.ChatCompletionToolMessageParam;
type UserMessage = OpenAI.Chat.Completions.ChatCompletionUserMessageParam;
type ContentPart = OpenAI.Chat.Completions.ChatCompletionContentPart;
type ImagePart = OpenAI.Chat.Completions.ChatCompletionContentPartImage;

/** Screenshots dropped from the history are replaced by this text. */
const REMOVED_SCREENSHOT = 'An earlier screenshot, removed to save space.';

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
 * Makes one screenshot cheap to send, for a picture that is now only history. The result keeps the same scene
 * but may lose detail and pixels.
 */
export type ShrinkScreen = (image: ScreenImage) => Promise<ScreenImage>;

/** What the history may cost. */
export interface ConversationLimits {
  /** How many pictures stay at all. Older ones become a short text. */
  readonly screenshots: number;
  /**
   * How many bytes of picture one request may carry. A model server caps the size of a request body, and
   * rejects anything larger outright, so this has to hold whatever the screen happens to look like.
   */
  readonly screenshotBytes: number;
}

/**
 * The message history of one local task, in Chat Completions shape.
 *
 * Every turn adds a screenshot, so the history is managed in two ways. The newest picture stays exactly as it
 * was captured, because the model grounds its next click on it. Every older picture is shrunk once, because it
 * only has to show what the screen looked like. Past `limits`, the oldest pictures become a short text.
 *
 * Chat Completions allows no image in a tool message, so a tool that took a picture answers with text and the
 * picture follows in a user message. That split is this class's other reason to exist.
 */
export class LocalConversation {
  private readonly history: Message[];

  constructor(
    system: string,
    taskPrompt: string,
    private readonly limits: ConversationLimits,
    private readonly shrink: ShrinkScreen,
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

  /** Answers every tool call of the last turn, then adds the pictures those tools took, then an optional note. */
  async addToolResults(results: readonly ToolMessage[], screens: readonly CapturedScreen[], note?: string): Promise<void> {
    this.history.push(...results);
    if (screens.length > 0) this.history.push({ role: 'user', content: screens.flatMap(asContentParts) });
    if (note !== undefined) this.history.push({ role: 'user', content: note });
    await this.budget();
  }

  addUserText(text: string): void {
    this.history.push({ role: 'user', content: text });
  }

  /** Adds a picture on its own, for the view of the screen the loop takes rather than one a tool call asked for. */
  async addScreen(screen: CapturedScreen): Promise<void> {
    this.history.push({ role: 'user', content: asContentParts(screen) });
    await this.budget();
  }

  /** Shrinks the pictures that are no longer the newest, then drops the oldest until the history fits. */
  private async budget(): Promise<void> {
    const images = this.imageParts();
    for (const { part } of images.slice(0, -1)) await shrinkPart(part, this.shrink);
    this.dropUntilItFits(images);
  }

  /**
   * Replaces the oldest pictures with text, oldest first, until the history is inside both limits. The newest
   * one always stays, however large it is, because a turn without it is a blind turn.
   */
  private dropUntilItFits(images: readonly PlacedImage[]): void {
    let count = images.length;
    let bytes = images.reduce((total, { part }) => total + part.image_url.url.length, 0);
    for (const { message, index, part } of images) {
      if (count <= 1) return;
      if (count <= this.limits.screenshots && bytes <= this.limits.screenshotBytes) return;
      count -= 1;
      bytes -= part.image_url.url.length;
      (message.content as ContentPart[])[index] = { type: 'text', text: REMOVED_SCREENSHOT };
    }
  }

  /** Every picture still in the history, oldest first, with where it sits so it can be replaced. */
  private imageParts(): PlacedImage[] {
    const placed: PlacedImage[] = [];
    for (const message of this.history) {
      if (message.role !== 'user' || !Array.isArray(message.content)) continue;
      message.content.forEach((part, index) => {
        if (part.type === 'image_url') placed.push({ message, index, part });
      });
    }
    return placed;
  }
}

/** One picture and the place in the history it can be replaced at. */
interface PlacedImage {
  readonly message: UserMessage;
  readonly index: number;
  readonly part: ImagePart;
}

/** Shrinks one picture in place, unless it has been shrunk already. */
async function shrinkPart(part: ImagePart, shrink: ShrinkScreen): Promise<void> {
  const image = readDataUrl(part.image_url.url);
  if (image === null || image.mediaType === 'image/jpeg') return;
  part.image_url.url = toDataUrl(await shrink(image));
}

function asContentParts({ label, ...image }: CapturedScreen): ContentPart[] {
  return [
    { type: 'text', text: label },
    { type: 'image_url', image_url: { url: toDataUrl(image) } },
  ];
}

const toDataUrl = ({ mediaType, base64 }: ScreenImage): string => `data:${mediaType};base64,${base64}`;

function readDataUrl(url: string): ScreenImage | null {
  const comma = url.indexOf(',');
  const mediaType = url.slice('data:'.length, url.indexOf(';'));
  if (comma === -1 || (mediaType !== 'image/png' && mediaType !== 'image/jpeg')) return null;
  return { mediaType, base64: url.slice(comma + 1) };
}
