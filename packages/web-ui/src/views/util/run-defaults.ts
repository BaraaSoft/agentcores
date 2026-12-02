/** The one machine the co-worker works on. Every Strategy and Workflow runs here for now. */
export const DEFAULT_MACHINE = 'Macbook';

/**
 * What a run is given when nobody chooses: one Job at a time and a $50 ceiling.
 *
 * Both the form, which offers them as the starting values of a draft, and the Workhub, which starts a saved
 * Strategy with no form at all, need these. They live here so neither area has to read them from the other.
 */
export const DEFAULT_RESOURCES: { readonly maxConcurrentJobs: number; readonly budgetLimit: number } = {
  maxConcurrentJobs: 1,
  budgetLimit: 50,
};
