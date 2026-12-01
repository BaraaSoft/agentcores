/**
 * Max plan → execute rounds for one Task before it is failed. Set for the smaller steps `doneWhen` asks for:
 * a step with a checkable finish line is a narrower piece of work, so a Task needs more of them.
 */
export const MAX_TASK_ITERATIONS = 24;

/** The latest earlier Tasks of the Job that go into the execution context; Task reasoning sees them all. */
export const EARLIER_TASKS_IN_EXECUTION_CONTEXT = 10;

/** Max memory records loaded into a Task's context. */
export const TASK_CONTEXT_RECORD_LIMIT = 8;

/** How far back gates are counted when telling Task reasoning how hard an account has been challenged. */
export const CHALLENGE_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * How often a running step asks whether the owner has paused the run. One screen turn takes seconds, and the
 * step stops at the next turn either way, so asking more often only adds queries.
 */
export const PAUSE_POLL_MS = 5_000;
