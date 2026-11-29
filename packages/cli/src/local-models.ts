/** One local model the CLI can set up, under a name nobody has to look up. */
export interface LocalModel {
  /** What `npx agentcores local <name>` takes. */
  readonly name: string;
  /** The Docker Hub reference to pull. */
  readonly reference: string;
  /** Roughly what the weights take, on disk and then in memory. */
  readonly gigabytes: number;
  /** One line for the picker. */
  readonly summary: string;
}

/**
 * The models we have a reason to offer, smallest memory first within a family. Qwen3.5 is natively
 * multimodal and reuses the Qwen3-VL vision encoder, so every entry speaks the same coordinate dialect.
 * A reference that is not listed still works: `local` passes anything with a `/` or a `:` straight to Docker.
 */
export const LOCAL_MODELS: readonly LocalModel[] = [
  {
    name: 'qwen',
    reference: 'ai/qwen3.5:9b-q4_K_XL',
    gigabytes: 6.9,
    summary: 'Qwen3.5 9B. The default. Needs about 24 GB of memory in the Mac.',
  },
  {
    name: 'qwen-small',
    reference: 'ai/qwen3.5:4b-q8_0',
    gigabytes: 5.2,
    summary: 'Qwen3.5 4B at 8-bit. Less accurate on screen, but it fits a 16 GB Mac.',
  },
  {
    name: 'qwen-vl',
    reference: 'ai/qwen3-vl:8B-UD-Q4_K_XL',
    gigabytes: 6.3,
    summary: 'Qwen3-VL 8B. The older model, for when Qwen3.5 does not load.',
  },
];

export const DEFAULT_LOCAL_MODEL = LOCAL_MODELS[0];

/**
 * The model `value` names: one of the short names, or a Docker reference used as it is. Returns null for a
 * word that is neither, so the caller can list the names it does know.
 */
export function findLocalModel(value: string): LocalModel | null {
  const known = LOCAL_MODELS.find((model) => model.name === value || model.reference === value);
  if (known !== undefined) return known;
  if (!value.includes('/') && !value.includes(':')) return null;
  return { name: value, reference: value, gigabytes: 0, summary: 'A model you named yourself.' };
}
