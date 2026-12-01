/**
 * What the steering saw on one turn, when it saw the model repeat itself. It is recorded on every repeat,
 * not only on the ones loud enough to answer, so a run's log shows how close the steering came to speaking
 * as well as when it did.
 */
export interface SteeringLog {
  /** How many turns the repeated pattern spans: 1 for the same turn again, 2 for a two-turn cycle. */
  readonly patternTurns: number;
  /** How many times that pattern has now run, counting the run that just finished. */
  readonly runs: number;
  /** The note sent to the model, or null when it was too early to speak or the steering had said enough. */
  readonly nudge: string | null;
}
