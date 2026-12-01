/**
 * Stops a step that is already running on screen once the owner pauses the run.
 *
 * The step loop checks for a pause between steps. That was enough when a step was a handful of screen turns,
 * but one `creative_design` step may run 150 of them. A real run kept clicking for six minutes after the
 * owner paused it, because the step it was in had no way to hear about the pause.
 *
 * So this polls while the step runs and aborts it. The execution layer already takes an `AbortSignal` and
 * stops at the next turn, so the Mac is free within one turn instead of one step.
 */
export class PauseWatcher {
  private readonly controller = new AbortController();
  private timer: NodeJS.Timeout | null = null;

  /**
   * @param isPaused asks whether the run is paused; it is called on a timer, not once.
   * @param everyMs how often to ask. One screen turn is seconds, so asking far more often buys nothing.
   */
  constructor(
    private readonly isPaused: () => Promise<boolean>,
    private readonly everyMs: number,
  ) {}

  /** The signal to hand the execution layer. It aborts once the run is paused. */
  get signal(): AbortSignal {
    return this.controller.signal;
  }

  /** True when this watcher stopped the step, rather than the step ending on its own. */
  get hasStopped(): boolean {
    return this.controller.signal.aborted;
  }

  /** Starts asking. The timer is unref'd, so a watcher nobody stopped cannot hold the process open. */
  start(): void {
    this.timer = setInterval(() => void this.check(), this.everyMs);
    this.timer.unref();
    // Ask once now too. The owner can pause in the gap between the step loop's own check and this first tick.
    void this.check();
  }

  /** Stops asking. Safe to call more than once, and safe to call after the watcher has already aborted. */
  stop(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  private async check(): Promise<void> {
    // A failed check is not a reason to stop the work. The step loop asks again between steps, so a pause
    // the database could not answer for is caught there instead.
    const paused = await this.isPaused().catch(() => false);
    if (!paused) return;
    this.stop();
    this.controller.abort();
  }
}
