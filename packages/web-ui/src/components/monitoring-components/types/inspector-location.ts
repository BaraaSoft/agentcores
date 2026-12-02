/** How the Where row treats a location path. */
export type InspectorLocationKind = 'url' | 'file' | 'place';

/**
 * The kind of media at a path, used to pick the icon (and the image preview when it is `image`).
 * Built from the file extension, or from the kind when there is no file.
 */
export type InspectorMediaKind =
  | 'folder'
  | 'image'
  | 'pdf'
  | 'spreadsheet'
  | 'document'
  | 'text'
  | 'cad'
  | 'design'
  | 'video'
  | 'audio'
  | 'archive'
  | 'web'
  | 'place'
  | 'file';

/** The Where block: a path, how to open it, and an optional image preview. */
export interface InspectorLocation {
  readonly path: string;
  readonly kind: InspectorLocationKind;
  readonly media: InspectorMediaKind;
  /** Browser URL for a web location. Absent for a place name such as "Slack". */
  readonly href?: string;
  /** Backend preview URL when `media` is `image` and the path is a local file. */
  readonly previewSrc?: string;
  /** True when a click should reveal the file in the machine's file manager. */
  readonly canReveal: boolean;
}
