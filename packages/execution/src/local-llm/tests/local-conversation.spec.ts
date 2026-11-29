import type OpenAI from 'openai';
import { type CapturedScreen, LocalConversation } from '../local-conversation';

const result = (id: string): OpenAI.Chat.Completions.ChatCompletionToolMessageParam => ({
  role: 'tool',
  tool_call_id: id,
  content: 'Taken. The image is in the message that follows this one.',
});

const screen = (id: string): CapturedScreen => ({ label: 'The image from your screenshot call:', mediaType: 'image/png', base64: id });

/** The image data still in the conversation, oldest first. */
const keptImages = (conversation: LocalConversation): string[] =>
  conversation.messages.flatMap((message) =>
    typeof message.content === 'string' || !Array.isArray(message.content)
      ? []
      : message.content.flatMap((part) => (part.type === 'image_url' ? [part.image_url.url.split(',')[1]] : [])),
  );

describe('LocalConversation', () => {
  it('starts with the system prompt and the task prompt', () => {
    expect(new LocalConversation('Rules.', 'Do it.', 3).messages).toEqual([
      { role: 'system', content: 'Rules.' },
      { role: 'user', content: 'Do it.' },
    ]);
  });

  it('answers each tool call with text and puts the picture in a user message after it', () => {
    const conversation = new LocalConversation('Rules.', 'Do it.', 3);
    conversation.addToolResults([result('c1')], [screen('s1')]);

    expect(conversation.messages.map((message) => message.role)).toEqual(['system', 'user', 'tool', 'user']);
    expect(keptImages(conversation)).toEqual(['s1']);
  });

  it('keeps only the newest screenshots, oldest dropped first', () => {
    const conversation = new LocalConversation('Rules.', 'Do it.', 2);
    conversation.addToolResults([result('c1')], [screen('s1')]);
    conversation.addToolResults([result('c2'), result('c3')], [screen('s2'), screen('s3')]);
    conversation.addToolResults([result('c4')], [screen('s4')]);

    expect(keptImages(conversation)).toEqual(['s3', 's4']);
    expect(JSON.stringify(conversation.messages)).toContain('An earlier screenshot, removed to save space.');
  });

  it('adds the model turn with its tool calls, and text messages in order', () => {
    const conversation = new LocalConversation('Rules.', 'Do it.', 3);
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
