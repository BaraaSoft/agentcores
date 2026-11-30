import * as z from 'zod/v4';

/**
 * What `planNextStep` must answer. Sent as the JSON schema output format, so every field is required;
 * the service turns the flat answer into a `PlannedStep`. It stays flat rather than one branch per
 * `isTaskDone`: with branches, Muse Spark answered "done" on Tasks it had not started.
 */
export const PLANNED_STEP_SCHEMA = z.object({
  rationale: z
    .string()
    .describe('One or two sentences: what the last result showed, and why this is the next step (or why the Task is done).'),
  isTaskDone: z.boolean().describe('True only when the step results show the Task action is achieved. Then the instruction is empty.'),
  needsHumanJudgment: z
    .boolean()
    .describe(
      'Last resort only. True when no step you can take will move the Task on: the account is signed out and no login ' +
        "was supplied, or the step needs a payment or terms accepted on the owner's behalf.",
    ),
  instruction: z
    .string()
    .describe(
      'The next step for the computer-use agent, complete on its own: where to go, what to do, any text to type in full, ' +
        'and which numbers to read back. When needsHumanJudgment, the question for the owner. ' +
        'Empty when isTaskDone.',
    ),
  doneWhen: z
    .string()
    .describe(
      'The finish test for this step: the end state the agent can confirm for itself once the step is over, in one or ' +
        'two sentences. Write what will be true then, not a repeat of the instruction. Make it something the agent can ' +
        'observe: what the screen shows, what a page, file, or record now contains, or which facts it has read and can ' +
        'report back. Never write a test it cannot run, such as "the research is complete" or "the tone is right". ' +
        'Cover this step only, never a later step or the whole Task. Empty when isTaskDone or needsHumanJudgment.',
    ),
  platform: z
    .string()
    .nullable()
    .describe('The domain of the site whose account the step acts as, e.g. "example.com". Null for local apps and for browsing that needs no login.'),
});
