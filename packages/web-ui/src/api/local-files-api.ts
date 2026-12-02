import { apiUrl, postJson } from './http-client';

/** The address of a local image for an `<img>` in the inspector. */
export function localFilePreviewUrl(path: string): string {
  return apiUrl(`/local-files/preview?path=${encodeURIComponent(path)}`);
}

/** Opens the file in the machine's file manager and selects it. */
export const localFilesApi = {
  reveal: (path: string): Promise<{ ok: true }> => postJson('/local-files/reveal', { path }),
};
