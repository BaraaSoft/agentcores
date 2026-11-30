import type OpenAI from 'openai';
import { ContextWindow, type WindowLimits } from '../context-window';

type Message = OpenAI.Chat.Completions.ChatCompletionMessageParam;

/** A picture costs 1,000 here, so a test can read the arithmetic off the message counts. */
const limits = (over: Partial<WindowLimits> = {}): WindowLimits => ({
  size: 10_000,
  reserved: 1_000,
  fixed: 0,
  clearAtLeast: 3_000,
  imageTokens: 1_000,
  keep: 2,
  ...over,
});

const head: Message[] = [
  { role: 'system', content: 'Rules.' },
  { role: 'user', content: 'Do it.' },
];

const screen = (id: string): Message => ({
  role: 'user',
  content: [
    { type: 'text', text: 'The screen now:' },
    { type: 'image_url', image_url: { url: `data:image/png;base64,${id}` } },
  ],
});

const turn = (id: string): Message => ({
  role: 'assistant',
  content: null,
  tool_calls: [{ id, type: 'function', function: { name: 'left_click', arguments: '{"coordinate":[1,2]}' } }],
});

const answer = (id: string): Message => ({ role: 'tool', tool_call_id: id, content: 'Done.' });

/** One full exchange: the model acts, the tool answers, and the loop shows it the screen. */
const exchange = (id: string): Message[] => [turn(id), answer(id), screen(id)];

const imagesIn = (messages: readonly Message[]): string[] =>
  messages.flatMap((message) =>
    Array.isArray(message.content)
      ? message.content.flatMap((part) => (part.type === 'image_url' ? [part.image_url.url.split(',')[1]] : []))
      : [],
  );

describe('ContextWindow', () => {
  it('sends a short history untouched', () => {
    const history = [...head, ...exchange('a'), ...exchange('b')];

    expect(new ContextWindow(limits()).fit(history)).toEqual(history);
  });

  it('keeps the system prompt and the task prompt however long the history runs', () => {
    const window = new ContextWindow(limits());
    const history = [...head, ...Array.from({ length: 20 }, (_, i) => exchange(`e${i}`)).flat()];

    expect(window.fit(history).slice(0, 2)).toEqual(head);
  });

  it('drops the oldest exchanges once the history passes the window', () => {
    const window = new ContextWindow(limits());
    // Nine pictures is 9,000 tokens, and 9,000 plus the 1,000 reserved for the reply is over the 10,000 window.
    const history = [...head, ...Array.from({ length: 9 }, (_, i) => exchange(`e${i}`)).flat()];

    const sent = window.fit(history);

    // It trims to 6,000, which is the window less the reply and the 3,000 one trim has to free.
    expect(imagesIn(sent)).toEqual(['e4', 'e5', 'e6', 'e7', 'e8']);
    expect(imagesIn(history)).toHaveLength(9);
  });

  it('never cuts into the middle of an exchange', () => {
    const window = new ContextWindow(limits());
    const history = [...head, ...Array.from({ length: 12 }, (_, i) => exchange(`e${i}`)).flat()];

    // A tool result whose call was dropped has nothing to answer, so the cut lands on the call that opens one.
    expect(window.fit(history)[2].role).toBe('assistant');
  });

  it('holds the cut still for the turns after a trim, so the server keeps its cached prefix', () => {
    const window = new ContextWindow(limits());
    const history = [...head, ...Array.from({ length: 9 }, (_, i) => exchange(`e${i}`)).flat()];

    const afterTrim = imagesIn(window.fit(history));
    history.push(...exchange('e9'));

    expect(imagesIn(window.fit(history))).toEqual([...afterTrim, 'e9']);
  });

  it('never gives back a message it dropped, even if the history shrinks', () => {
    const window = new ContextWindow(limits());
    const history = [...head, ...Array.from({ length: 9 }, (_, i) => exchange(`e${i}`)).flat()];
    const trimmed = window.fit(history).length;

    expect(window.fit(history)).toHaveLength(trimmed);
    expect(window.fit(history)).toHaveLength(trimmed);
  });

  it('keeps the newest message however large the history has grown', () => {
    const window = new ContextWindow(limits({ size: 1_500, clearAtLeast: 1_000 }));
    const history = [...head, ...Array.from({ length: 6 }, (_, i) => exchange(`e${i}`)).flat()];

    expect(imagesIn(window.fit(history))).toEqual(['e5']);
  });

  it('counts the tool schemas, which ride with every request outside the messages', () => {
    const window = new ContextWindow(limits({ fixed: 5_000 }));
    // The schemas plus five pictures is already over the window, so fewer pictures survive than without them.
    const history = [...head, ...Array.from({ length: 5 }, (_, i) => exchange(`e${i}`)).flat()];

    expect(imagesIn(window.fit(history))).toEqual(['e4']);
  });

  it('counts a picture at the flat rate the server charges, not at its size', () => {
    const window = new ContextWindow(limits());
    const small = screen('x');
    const large: Message = {
      role: 'user',
      content: [{ type: 'image_url', image_url: { url: `data:image/png;base64,${'y'.repeat(100_000)}` } }],
    };

    expect(window.estimate([small])).toBeCloseTo(window.estimate([large]), -2);
  });
});
