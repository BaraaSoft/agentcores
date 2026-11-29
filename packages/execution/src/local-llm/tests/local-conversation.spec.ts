import type OpenAI from 'openai';
import {
  type CapturedScreen,
  type ConversationLimits,
  LocalConversation,
  type ScreenImage,
  type ShrinkScreen,
} from '../local-conversation';

const result = (id: string): OpenAI.Chat.Completions.ChatCompletionToolMessageParam => ({
  role: 'tool',
  tool_call_id: id,
  content: 'Taken. The image is in the message that follows this one.',
});

const screen = (id: string): CapturedScreen => ({ label: 'The image from your screenshot call:', mediaType: 'image/png', base64: id });

/** Stands in for the image processor: marks the picture so a test can see it was shrunk, and counts the calls. */
const fakeShrink = (): ShrinkScreen & { calls: number } => {
  const shrink = async (image: ScreenImage): Promise<ScreenImage> => {
    shrink.calls += 1;
    return { mediaType: 'image/jpeg', base64: `small(${image.base64})` };
  };
  shrink.calls = 0;
  return shrink;
};

const limits = (screenshots: number, screenshotBytes = Number.MAX_SAFE_INTEGER): ConversationLimits => ({
  screenshots,
  screenshotBytes,
});

const open = (screenshots: number, screenshotBytes?: number, shrink: ShrinkScreen = fakeShrink()): LocalConversation =>
  new LocalConversation('Rules.', 'Do it.', limits(screenshots, screenshotBytes), shrink);

/** The image data still in the conversation, oldest first. */
const keptImages = (conversation: LocalConversation): string[] =>
  conversation.messages.flatMap((message) =>
    typeof message.content === 'string' || !Array.isArray(message.content)
      ? []
      : message.content.flatMap((part) => (part.type === 'image_url' ? [part.image_url.url.split(',')[1]] : [])),
  );

describe('LocalConversation', () => {
  it('starts with the system prompt and the task prompt', () => {
    expect(open(3).messages).toEqual([
      { role: 'system', content: 'Rules.' },
      { role: 'user', content: 'Do it.' },
    ]);
  });

  it('answers each tool call with text and puts the picture in a user message after it', async () => {
    const conversation = open(3);
    await conversation.addToolResults([result('c1')], [screen('s1')]);

    expect(conversation.messages.map((message) => message.role)).toEqual(['system', 'user', 'tool', 'user']);
    expect(keptImages(conversation)).toEqual(['s1']);
  });

  it('keeps only the newest screenshots, oldest dropped first', async () => {
    const conversation = open(2);
    await conversation.addToolResults([result('c1')], [screen('s1')]);
    await conversation.addToolResults([result('c2'), result('c3')], [screen('s2'), screen('s3')]);
    await conversation.addToolResults([result('c4')], [screen('s4')]);

    expect(keptImages(conversation)).toEqual(['small(s3)', 's4']);
    expect(JSON.stringify(conversation.messages)).toContain('An earlier screenshot, removed to save space.');
  });

  it('leaves the newest screenshot as captured and shrinks every older one', async () => {
    const conversation = open(5);
    await conversation.addScreen(screen('s1'));
    await conversation.addScreen(screen('s2'));
    await conversation.addScreen(screen('s3'));

    expect(keptImages(conversation)).toEqual(['small(s1)', 'small(s2)', 's3']);
    expect(JSON.stringify(conversation.messages)).toContain('data:image/jpeg;base64,small(s1)');
  });

  it('shrinks each screenshot once, however many turns follow it', async () => {
    const shrink = fakeShrink();
    const conversation = open(5, undefined, shrink);
    await conversation.addScreen(screen('s1'));
    await conversation.addScreen(screen('s2'));
    await conversation.addScreen(screen('s3'));
    await conversation.addScreen(screen('s4'));

    expect(shrink.calls).toBe(3);
    expect(keptImages(conversation)).toEqual(['small(s1)', 'small(s2)', 'small(s3)', 's4']);
  });

  it('drops screenshots once the history is over its byte budget', async () => {
    // Each data URL is about 30 bytes here, so a 60 byte budget has room for two of them.
    const conversation = open(10, 60);
    await conversation.addScreen(screen('s1'));
    await conversation.addScreen(screen('s2'));
    await conversation.addScreen(screen('s3'));

    expect(keptImages(conversation)).toEqual(['small(s2)', 's3']);
  });

  it('never drops the newest screenshot, however large it is', async () => {
    const conversation = open(10, 1);
    await conversation.addScreen(screen('s1'));
    await conversation.addScreen(screen('s2'));

    expect(keptImages(conversation)).toEqual(['s2']);
  });

  it('adds the model turn with its tool calls, and text messages in order', () => {
    const conversation = open(3);
    conversation.addModelTurn({
      role: 'assistant',
      content: 'Looking.',
      refusal: null,
      tool_calls: [{ id: 'c1', type: 'function', function: { name: 'screenshot', arguments: '{}' } }],
    });
    conversation.addUserText('Call a tool.');

    expect(conversation.messages.map((message) => message.role)).toEqual(['system', 'user', 'assistant', 'user']);
    expect(conversation.messages[2]).toMatchObject({ tool_calls: [{ id: 'c1' }] });
  });
});
