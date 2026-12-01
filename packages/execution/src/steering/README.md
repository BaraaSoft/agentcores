# Steering

Keeps the execution loop from spending a whole Task on a move that is not working.

A small local model has no sense of its own progress. It cannot tell "I clicked the swatch and the colour
changed" from "I clicked the swatch and nothing happened", because the loop answers both with `Done.`. Left
alone it repeats the same move until the step budget runs out, and the Task ends with nothing to show.

`NudgeSteering` watches the calls for that pattern and sends the model a note when it finds one.

- [Why not compare the screen](#why-not-compare-the-screen)
- [The collapsing stack](#the-collapsing-stack)
- [Counting runs](#counting-runs)
- [Being wrong cheaply](#being-wrong-cheaply)
- [The whole algorithm](#the-whole-algorithm)
- [Reading it in the log](#reading-it-in-the-log)
- [Settings](#settings)
- [What it does not catch](#what-it-does-not-catch)
- [Using it](#using-it)

---

## Why not compare the screen

The obvious test is "the screen did not change". It does not work.

Two screenshots of a still screen are never equal byte for byte. The menu bar clock ticks, the text caret
blinks, and a hover state lingers under the pointer. A hash of the image would never match, so the guard
would never fire.

There is no other progress signal either. Every action that is not a picture returns the same tool result:

```ts
case 'done':
  return { result: textResult(call, 'Done.'), screen: null, isError: false };
```

So the steering works from what the model asked for, not from what the screen shows.

## The collapsing stack

Each turn becomes one **signature**: every call of that turn, in order, with its arguments. Arguments are
rewritten with sorted keys and no spacing first, so `{"x":10,"y":20}` and `{"y":20, "x":10}` are one turn and
not two.

Coordinates are rounded into cells of `COORDINATE_CELL` as well, on the 0-1000 grid the models answer on. A
model aiming at one control does not send one point twice. In the run that prompted this, a 27B sat on one
Canva button for 25 turns and sent `[603,537]`, `[603,545]`, `[604,545]` and `[605,544]`. Those are four
signatures, so nothing collapsed and nothing was ever said. Rounded, they are one.

Only `coordinate`, `start_coordinate` and `region` are rounded. Every other number a tool takes, such as a
scroll amount or a repeat count, means what it says and is compared as written.

Signatures go on a stack. After each push, the stack **collapses** if its last `k` entries repeat the `k`
before them. It tries `k = 1` first, then `2`, then `3`. A collapse drops the repeat and keeps the pattern
once.

| Stack after the push | Collapses to | Pattern length |
| --- | --- | --- |
| `A A` | `A` | 1 |
| `A B A B` | `A B` | 2 |
| `A B C A B C` | `A B C` | 3 |

One rule covers a stuck click and a zoom, scroll, zoom, scroll cycle alike. The cycle is the case that
matters in practice, and a test that only compared the incoming signature against the top of the stack would
never see it, because in `A B A B` nothing ever matches the top.

Here is a cycle collapsing twice:

```mermaid
flowchart LR
    T1["turn 1<br/>zoom"] --> S1["[A]"]
    S1 --> T2["turn 2<br/>scroll"] --> S2["[A B]"]
    S2 --> T3["turn 3<br/>zoom"] --> S3["[A B A]"]
    S3 --> T4["turn 4<br/>scroll"] --> S4["[A B A B]"]
    S4 --> C1(["collapse k=2<br/>run 2 of A B"])
    C1 --> S5["[A B]"]
    S5 --> T5["turn 5<br/>zoom"] --> S6["[A B A]"]
    S6 --> T6["turn 6<br/>scroll"] --> S7["[A B A B]"]
    S7 --> C2(["collapse k=2<br/>run 3 of A B"])
    C2 --> N["nudge"]

    style C1 stroke-dasharray: 4 4
    style C2 stroke-dasharray: 4 4
    style N stroke-width:3px
```

## Counting runs

One collapse means a pattern ran twice. That is also what an honest retry looks like: the first click missed,
so the model clicks again. So one collapse must never fire the nudge.

The nudge waits for **three runs**, which is two collapses of the same pattern.

A turn that collapses nothing does **not** reset the count. It cannot. After `A B A B` collapses to `A B`,
the next push is `A`, which matches nothing, and the pattern needs that push before it can come round again.
Resetting there would mean a two-turn cycle never fires at all.

Two things reset the count instead:

1. A collapse of a **different** pattern. The model is stuck on something else now.
2. A gap of more than six turns since the last collapse. The model moved on and came back, rather than never
   having left.

## Being wrong cheaply

The test is a heuristic and it will sometimes fire on real work. A long page scrolled by equal steps looks
exactly like a loop from the outside.

That is why the nudge is a note attached to the tool results, not a refusal:

- **The action still runs.** Nothing is blocked or skipped.
- **The wording lets the model disagree.** It says to carry on if the actions are still making progress, and
  to change approach or report only if the screen looks unchanged.
- **It speaks at most twice per Task,** with at least four turns between. A guard that talks every turn
  becomes noise the model learns to skip.

The design accepts false positives because each one costs about forty tokens and nothing else.

## The whole algorithm

```mermaid
flowchart TB
    Start(["one turn's tool calls"]) --> Sig["signature = each call's name and<br/>canonical arguments, joined in order<br/>(keys sorted, coordinates rounded to cells)"]
    Sig --> Push["push onto the stack"]
    Push --> Try{"do the last k entries repeat<br/>the k before them?<br/>k = 1, then 2, then 3"}

    Try -->|no| Quiet1["say nothing"]
    Try -->|yes| Drop["drop the repeated tail,<br/>keep the pattern once"]

    Drop --> Same{"same pattern as the last collapse,<br/>and within 6 turns of it?"}
    Same -->|yes| Inc["runs = runs + 1"]
    Same -->|no| Reset["runs = 1"]

    Reset --> Quiet2["say nothing"]
    Inc --> Enough{"runs reached 3?"}
    Enough -->|no| Quiet2
    Enough -->|yes| Allowed{"fewer than 2 nudges so far,<br/>and 4+ turns since the last?"}
    Allowed -->|no| Quiet2
    Allowed -->|yes| Fire["return the nudge,<br/>reset runs to 0"]

    style Fire stroke-width:3px
```

## Reading it in the log

`observe` returns a `SteeringLog` on **every** repeat, not only on the ones it answers. A turn that repeated
nothing returns null.

```ts
interface SteeringLog {
  readonly patternTurns: number; // 1 for the same turn again, 2 for a two-turn cycle
  readonly runs: number;         // how many times that pattern has now run
  readonly nudge: string | null; // the note sent, or null when it was too early or it had said enough
}
```

The provider hangs it on the turn it reports through `onTurn`, so the backend logs it next to the tool calls
that caused it. A near miss therefore shows up too, which is how you tell "the steering never fires" from
"the model never loops":

```
DEBUG [Execution] Turn 14: zoom {"region":"top"} [input 1200, cached 11000, ...]
WARN  [Execution] Turn 14: repeated the same 2 turns, run 2
DEBUG [Execution] Turn 16: zoom {"region":"top"} [input 1200, cached 11000, ...]
WARN  [Execution] Turn 16: repeated the same 2 turns, run 3, nudged
```

It logs at `warn` while the turns log at `debug`, because a loop is the one thing a run cannot get out of by
itself. `, nudged` on the end is the only line where the model was actually told something.

## Settings

They are constants in `nudge-steering.ts`, not environment variables. They tune one heuristic, and an owner
has no way to know a better value for them than the measurements that set them.

| Constant | Value | What it does |
| --- | --- | --- |
| `MAX_PATTERN` | 3 | Longest cycle the stack collapses. |
| `RUNS_BEFORE_NUDGE` | 3 | Runs of one pattern before the nudge fires. |
| `COLLAPSE_GAP` | 6 | Turns between collapses before it counts as a fresh start. |
| `MAX_NUDGES` | 2 | Nudges one Task may get. |
| `NUDGE_GAP` | 4 | Turns between two nudges. |
| `MAX_STACK` | 32 | Entries kept, to bound a Task that never loops. |
| `COORDINATE_CELL` | 16 | How wide a cell is when a coordinate is rounded into one. |

## What it does not catch

A model that clicks somewhere new and wrong every turn never repeats a signature, so this says nothing about
it. That case belongs to the step's own finish test, `doneWhen`, and to the step budget. Loosening the test
to catch it would mean interrupting real work, which costs more than it saves.

A cell is a rounding, not an overlap test, so a model that reads one part of the screen through a run of
zooms on different regions of it also gets through. The same run zoomed into `[480,430,680,470]`, then
`[480,415,680,510]`, then `[475,415,750,500]`, all to read one piece of text. Those differ by far more than a
cell, and deciding that two rectangles mean the same area needs geometry this does not do.

Two points either side of a cell edge read as different, even when they are a pixel apart. That costs a
collapse the guard could have had, which is the cheap way to be wrong: a missed loop is a quiet guard, while
a wrong collapse is a nudge during real work.

## Using it

The class knows nothing about any SDK. It compares `TurnCall`, which is a name and an arguments string, and
`reshapeObject` strips a tool call down to one. That static takes its parameter by shape rather than by an SDK
type, so the Chat Completions call and the Messages call both fit it:

```ts
const steering = new NudgeSteering();
// ...once per turn, before the calls are performed:
const steer = steering.observe(calls.map(NudgeSteering.reshapeObject));
onTurn?.({ ...turn, ...(steer === null ? {} : { steering: steer }) });
const note = isLastTurn ? LAST_TURN_NOTE : (steer?.nudge ?? undefined);
conversation.addToolResults(results, seen, note);
```

One instance belongs to one Task. The last-turn note outranks a nudge, because it asks for a report outright
while the nudge only suggests one.

Today only `LocalComputerUseProvider` uses it. The Muse and Claude loops run stronger models that judge their
own progress, so they do not need it, but nothing in the class stops them from adding it.
