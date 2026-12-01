/**
 * One tool call of a turn, reduced to what tells two turns apart. It is deliberately not an SDK type: the
 * steering only compares calls, so it has no reason to know which provider produced them.
 */
export interface TurnCall {
  readonly name: string;
  /** The call's arguments as the model wrote them, a JSON object string. */
  readonly arguments: string;
}
