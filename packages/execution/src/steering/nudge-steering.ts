import type { SteeringLog } from './steering-log';
import type { TurnCall } from './turn-call';

/** Longest cycle the stack collapses. Three covers the loops seen in practice without matching real work. */
const MAX_PATTERN = 3;

/** How many times one pattern must run before the nudge fires. Three, so a retry after a failure never does. */
const RUNS_BEFORE_NUDGE = 3;

/** Turns between two collapses of one pattern before it counts as a fresh start rather than the same loop. */
const COLLAPSE_GAP = 6;

/** Nudges one task may get. A guard that keeps talking becomes noise the model learns to skip. */
const MAX_NUDGES = 2;

/** Turns between two nudges, so the second lands after the model had a real chance to change course. */
const NUDGE_GAP = 4;

/** Entries kept. Collapsing keeps the stack short on its own; this only bounds a task that never loops. */
const MAX_STACK = 32;

/** Joins the turns of a pattern into one key. No signature can hold it, so no two patterns can collide. */
const PATTERN_SEPARATOR = '\u0000';

/**
 * How wide a cell is when a coordinate is rounded into one, on the 0-1000 grid the models answer on.
 *
 * A model aiming at one control does not send one point twice. A measured run sent [603,537], [603,545],
 * [604,545] and [605,544] for a single button, and those four are four signatures, so nothing collapsed while
 * the model sat on that button for 25 turns. Rounding to a cell makes them one.
 *
 * 16 is under 2% of the screen, which is narrower than anything worth clicking, so two real controls hardly
 * ever share a cell. Points either side of a cell edge still read as different, which costs a collapse the
 * guard could have had. That is the safe way to be wrong.
 */
const COORDINATE_CELL = 16;

/**
 * The arguments that hold screen coordinates, and so the only numbers worth rounding. Every other number a
 * tool takes, such as a scroll amount, a repeat count, or a duration in seconds, means exactly what it says.
 */
const COORDINATE_KEYS: ReadonlySet<string> = new Set(['coordinate', 'start_coordinate', 'region']);

const NUDGE =
  'You have now repeated the same set of actions three times. If they are still making progress, carry on. ' +
  'If the screen looks the same as it did before them, this approach is not working: try a different one, or ' +
  'call submit_task_report with what you have.';

/**
 * Notices that the model has stopped making progress, and says so.
 *
 * A small model has no sense of its own progress. It cannot tell "I clicked the swatch and the colour
 * changed" from "I clicked the swatch and nothing happened", because the loop answers both with `Done.`. Left
 * alone it will repeat the same move until the step budget runs out, and the Task dies with nothing to show.
 *
 * The screen cannot settle this. Two screenshots are never equal byte for byte: the clock, the caret, and a
 * hover state all move while the screen is otherwise doing nothing. So this works from the calls instead.
 *
 * ## The stack
 *
 * Each turn becomes one signature: every call of that turn, in order, with its arguments. Coordinates are
 * rounded to a {@link COORDINATE_CELL} first, because a model aiming at one control sends a slightly
 * different point each time and the raw points never match. The signature goes on a stack. After each push
 * the stack collapses if its last k entries repeat the k before them, for k up to {@link MAX_PATTERN}. A
 * collapse drops the repeat and keeps the pattern once.
 *
 *     A A          -> A        (k = 1)
 *     A B A B      -> A B      (k = 2)
 *     A B C A B C  -> A B C    (k = 3)
 *
 * One rule covers a stuck click and a zoom-scroll-zoom-scroll cycle alike. The cycle is the case that matters,
 * and a test that only compared against the top of the stack would miss it.
 *
 * ## Counting runs
 *
 * One collapse means a pattern ran twice, which is also what an honest retry after a failure looks like. So
 * the nudge waits for {@link RUNS_BEFORE_NUDGE} runs, which is two collapses of the same pattern.
 *
 * A turn that collapses nothing does not reset the count. It cannot: after `A B A B` collapses, the next push
 * is `A`, which matches nothing, and the pattern needs that push to come round again. What resets the count is
 * a collapse of a different pattern, or a gap of more than {@link COLLAPSE_GAP} turns, which means the model
 * moved on and came back rather than being stuck.
 *
 * ## Being wrong cheaply
 *
 * The test is a heuristic and it will sometimes fire on real work, such as a page scrolled by equal steps.
 * That is why the nudge is a note on the tool results rather than a refusal: the action still runs, and the
 * model is told to carry on if it is getting somewhere. The limits on how often it may speak keep a wrong
 * guess from turning into nagging.
 *
 * It misses the opposite case: a model that clicks somewhere new and wrong every turn never repeats a
 * signature. The step budget and the step's own finish test cover that one.
 *
 * A cell is not an overlap test, so it also misses a model that reads one part of the screen through a run of
 * zooms on different regions of it. Those regions differ by far more than a cell, and deciding that two
 * rectangles mean the same area needs geometry this does not do.
 */
export class NudgeSteering {
  private readonly stack: string[] = [];
  private turn = 0;
  private lastPattern: string | null = null;
  private lastCollapseTurn = 0;
  private runs = 0;
  private nudges = 0;
  private lastNudgeTurn = Number.NEGATIVE_INFINITY;

  /**
   * Reduces one SDK's tool call to a {@link TurnCall}. The parameter is described by its shape rather than by
   * an SDK type, so both the Chat Completions and the Messages call fit it and this class still imports from
   * no vendor. Use it to feed {@link observe}: `calls.map(NudgeSteering.reshapeObject)`.
   */
  static reshapeObject(call: { readonly function: { readonly name: string; readonly arguments: string } }): TurnCall {
    return { name: call.function.name, arguments: call.function.arguments };
  }

  /**
   * Takes the calls of one turn and reports what it made of them, or null when that turn repeated nothing.
   * Call it once per turn, with the turns in the order they happened.
   *
   * A log comes back for every repeat, even one too early to answer, so a run shows the steering working
   * rather than only the two moments it speaks.
   */
  observe(calls: readonly TurnCall[]): SteeringLog | null {
    this.turn += 1;
    this.stack.push(signatureOf(calls));
    if (this.stack.length > MAX_STACK) this.stack.shift();

    const pattern = this.collapse();
    if (pattern === null) return null;

    const isSameLoop = pattern === this.lastPattern && this.turn - this.lastCollapseTurn <= COLLAPSE_GAP;
    this.runs = isSameLoop ? this.runs + 1 : 1;
    this.lastPattern = pattern;
    this.lastCollapseTurn = this.turn;

    // A pattern that has run N times has collapsed N - 1 times.
    const seen = { patternTurns: pattern.split(PATTERN_SEPARATOR).length, runs: this.runs + 1 };
    if (this.runs < RUNS_BEFORE_NUDGE - 1) return { ...seen, nudge: null };
    if (this.nudges >= MAX_NUDGES || this.turn - this.lastNudgeTurn < NUDGE_GAP) return { ...seen, nudge: null };

    this.nudges += 1;
    this.lastNudgeTurn = this.turn;
    // Spent, so the same loop must run the full count again before it may speak a second time.
    this.runs = 0;
    return { ...seen, nudge: NUDGE };
  }

  /**
   * Drops the repeated tail of the stack and returns the pattern that repeated, or null when none did. It
   * tries the shortest cycle first, so `A A A A` reads as `A` twice rather than `A A` once.
   */
  private collapse(): string | null {
    for (let k = 1; k <= MAX_PATTERN; k += 1) {
      const start = this.stack.length - 2 * k;
      if (start < 0) break;
      const tail = this.stack.slice(start + k);
      const before = this.stack.slice(start, start + k);
      if (!isEqual(tail, before)) continue;
      this.stack.length -= k;
      return tail.join(PATTERN_SEPARATOR);
    }
    return null;
  }
}

/** One turn as one string. Arguments are rewritten so only a real difference can make two equal turns differ. */
function signatureOf(calls: readonly TurnCall[]): string {
  return calls.map((call) => `${call.name}(${canonical(call.arguments)})`).join(';');
}

function canonical(args: string): string {
  try {
    return JSON.stringify(normalised(JSON.parse(args)));
  } catch {
    // Arguments the model wrote as invalid JSON still identify the turn, so they are compared as written.
    return args;
  }
}

/** Sorts keys, so spacing and order cannot matter, and rounds coordinates, so a few pixels cannot either. */
function normalised(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalised);
  if (value === null || typeof value !== 'object') return value;
  const source = value as Record<string, unknown>;
  return Object.fromEntries(
    Object.keys(source)
      .sort()
      .map((key) => [key, COORDINATE_KEYS.has(key) ? inCells(source[key]) : normalised(source[key])]),
  );
}

/** A point or a region as the cells it falls in. Anything that is not a list of numbers is left as it is. */
function inCells(value: unknown): unknown {
  if (!Array.isArray(value) || !value.every((entry) => typeof entry === 'number')) return normalised(value);
  return (value as number[]).map((entry) => Math.round(entry / COORDINATE_CELL));
}

function isEqual(left: readonly string[], right: readonly string[]): boolean {
  return left.every((entry, index) => entry === right[index]);
}
