/**
 * Longest a heading may run. The inspector is 380px wide and sets its title at 17px, so this is about two and
 * a half lines there, and the card clamps at two lines of its own.
 */
const MAX_TITLE = 96;

/**
 * Shortest run of text worth taking as a sentence. Below this the match was an abbreviation such as "e.g.",
 * not the end of an idea, so the whole text is cut instead.
 */
const MIN_SENTENCE = 24;

/** A full stop only ends a sentence when a space follows it, which keeps "logo.svg" and "agentcores.ai" whole. */
const FIRST_SENTENCE = /^(.*?[.!?])\s/s;

/** Punctuation left dangling by a cut, which should not be the last thing a heading shows. */
const TRAILING_PUNCTUATION = /[,;:.]$/;

/**
 * The opening of a long instruction, for a heading.
 *
 * A Task carries no short name, only the full `action` its Job wrote, and that runs to a paragraph. A Job has
 * both `name` and `objective`, so its panel can show one and read the other; a Task has to make its heading
 * out of the only text it has. This takes the first sentence, then cuts that at a word if it is still long.
 * The full text is still shown below, so nothing a cut removes is lost.
 */
export function shortTitle(text: string): string {
  const trimmed = text.trim();
  const sentence = FIRST_SENTENCE.exec(trimmed)?.[1];
  const head = sentence !== undefined && sentence.length >= MIN_SENTENCE ? sentence : trimmed;
  if (head.length <= MAX_TITLE) return head.replace(TRAILING_PUNCTUATION, '');

  const cut = head.slice(0, MAX_TITLE);
  const lastSpace = cut.lastIndexOf(' ');
  // A cut that lands early leaves too little to read, so one long word is broken rather than dropped.
  const kept = lastSpace > MAX_TITLE / 2 ? cut.slice(0, lastSpace) : cut;
  return `${kept.replace(TRAILING_PUNCTUATION, '')}…`;
}
