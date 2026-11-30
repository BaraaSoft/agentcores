import type { AccountCredentials } from './account-credentials';
import type { ExecutionScope } from './execution-scope';

/**
 * What the backend's Task processor hands to the execution layer: one mechanical instruction
 * plus the minimum context needed to carry it out.
 * `context` must be built from the safe memory zone only — never sealed data.
 */
export interface ExecutionTask {
  readonly taskId: string;
  /** Concrete instruction, e.g. "Open r/AICompanion and reply to the top thread with this text: …". */
  readonly instruction: string;
  /**
   * The finish test for `instruction`: the end state the agent can confirm for itself once the step is over,
   * so it stops at a checkable point instead of judging an abstract goal. Left out when there is none.
   */
  readonly doneWhen?: string;
  readonly context: string;
  /** The Task around the instruction and the work left for later Tasks. Left out when there is no Task, as in a desktop check. */
  readonly scope?: ExecutionScope;
  /** Hard cap on computer-use loop iterations before giving up. */
  readonly maxSteps: number;
  /** Login for the account this task acts as, so a signed-out session can be resumed. `null` when none is needed. */
  readonly credentials: AccountCredentials | null;
  /** Capture the screen once the instruction ends and return it as `finalScreenshot`. Off when left out. */
  readonly returnsScreenshot?: boolean;
}
