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

/** The Where block: one media card with a name, where it sits, how to open it, and an optional preview. */
export interface InspectorLocation {
  /** The whole address, kept for the tooltip and for the reveal call. */
  readonly path: string;
  /** The leading line: the file name, the host of a URL, or the name of a place. */
  readonly name: string;
  /** The quiet second line: the folder that holds the file, or the rest of the URL. Absent for a place. */
  readonly parent?: string;
  /** The short tag on the right, such as `TXT`, `PNG`, or `FOLDER`. */
  readonly tag: string;
  readonly kind: InspectorLocationKind;
  readonly media: InspectorMediaKind;
  /** Browser URL for a web location. Absent for a place name such as "Slack". */
  readonly href?: string;
  /** Backend preview URL when `media` is `image` and the path is a local file. */
  readonly previewSrc?: string;
  /** True when a click should show the path in the machine's file manager. */
  readonly canReveal: boolean;
}
