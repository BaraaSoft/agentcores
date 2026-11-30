import type OpenAI from 'openai';
import { type CapturedScreen, LocalConversation } from '../local-conversation';

const result = (id: string): OpenAI.Chat.Completions.ChatCompletionToolMessageParam => ({
  role: 'tool',
  tool_call_id: id,
  content: 'Taken. The image is in the message that follows this one.',
});

const screen = (id: string): CapturedScreen => ({ label: 'The image from your screenshot call:', mediaType: 'image/png', base64: id });

const open = (): LocalConversation => new LocalConversation('Rules.', 'Do it.');

/** The image data still in the conversation, oldest first. */
const keptImages = (conversation: LocalConversation): string[] =>
  conversation.messages.flatMap((message) =>
    typeof message.content === 'string' || !Array.isArray(message.content)
      ? []
      : message.content.flatMap((part) => (part.type === 'image_url' ? [part.image_url.url.split(',')[1]] : [])),
  );

describe('LocalConversation', () => {
  it('starts with the system prompt and the task prompt', () => {
    expect(open().messages).toEqual([
      { role: 'system', content: 'Rules.' },
      { role: 'user', content: 'Do it.' },
    ]);
  });

  it('answers each tool call with text and puts the picture in a user message after it', () => {
    const conversation = open();
    conversation.addToolResults([result('c1')], [screen('s1')]);

    expect(conversation.messages.map((message) => message.role)).toEqual(['system', 'user', 'tool', 'user']);
    expect(keptImages(conversation)).toEqual(['s1']);
  });

  it('never changes a message it has written, so the server keeps its cached prompt prefix', () => {
    const conversation = open();
    conversation.addScreen(screen('s1'));
    const afterFirst = structuredClone(conversation.messages) as unknown[];

    conversation.addToolResults([result('c1')], [screen('s2')]);
    conversation.addScreen(screen('s3'));

    expect(conversation.messages.slice(0, afterFirst.length)).toEqual(afterFirst);
    expect(keptImages(conversation)).toEqual(['s1', 's2', 's3']);
  });

  it('adds the model turn with its tool calls, and text messages in order', () => {
    const conversation = open();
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

  it('writes the note after the pictures of the same turn', () => {
    const conversation = open();
    conversation.addToolResults([result('c1')], [screen('s1')], 'This is your last turn.');

    expect(conversation.messages.at(-1)).toEqual({ role: 'user', content: 'This is your last turn.' });
  });
});
