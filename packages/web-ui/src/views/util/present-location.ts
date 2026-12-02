import { localFilePreviewUrl } from '../../api/local-files-api';
import type { InspectorLocation, InspectorLocationKind, InspectorMediaKind } from '../../components/monitoring-components/types/inspector-location';

const IMAGE = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'heic', 'tif', 'tiff']);
const SPREADSHEET = new Set(['xls', 'xlsx', 'csv', 'tsv', 'numbers', 'ods']);
const DOCUMENT = new Set(['doc', 'docx', 'odt', 'rtf', 'pages']);
const TEXT = new Set(['txt', 'md', 'markdown', 'json', 'xml', 'yaml', 'yml', 'log', 'csv']);
const CAD = new Set(['dwg', 'dxf', 'step', 'stp', 'iges', 'igs', 'stl', '3dm', 'obj', 'fbx']);
const DESIGN = new Set(['fig', 'sketch', 'ai', 'psd', 'psb', 'xd', 'afdesign', 'canva']);
const VIDEO = new Set(['mp4', 'mov', 'webm', 'mkv', 'avi', 'm4v']);
const AUDIO = new Set(['mp3', 'wav', 'aac', 'm4a', 'flac', 'ogg']);
const ARCHIVE = new Set(['zip', 'tar', 'gz', 'tgz', 'rar', '7z']);

/** The file extension of a path, lower case, without the dot. Empty when there is none. */
function extensionOf(path: string): string {
  const base = path.split(/[\\/]/).pop() ?? path;
  const bare = base.split('?')[0]?.split('#')[0] ?? base;
  const dot = bare.lastIndexOf('.');
  if (dot <= 0 || dot === bare.length - 1) return '';
  return bare.slice(dot + 1).toLowerCase();
}

/** Classifies a location string as a web URL, a local file, or a named place such as "Slack". */
function kindOf(path: string): InspectorLocationKind {
  if (/^https?:\/\//i.test(path)) return 'url';
  if (path.startsWith('/') || path.startsWith('~/') || /^[A-Za-z]:[\\/]/.test(path)) return 'file';
  if (/^[a-z0-9.-]+\.[a-z]{2,}([/:?]|$)/i.test(path)) return 'url';
  return 'place';
}

/** Picks the media kind from the path's extension, or from the location kind when there is no file. */
function mediaOf(path: string, kind: InspectorLocationKind): InspectorMediaKind {
  if (kind === 'url') return 'web';
  if (kind === 'place') return 'place';
  const ext = extensionOf(path);
  if (ext === '') return 'folder';
  if (IMAGE.has(ext)) return 'image';
  if (ext === 'pdf') return 'pdf';
  if (SPREADSHEET.has(ext)) return 'spreadsheet';
  if (DOCUMENT.has(ext)) return 'document';
  if (TEXT.has(ext)) return 'text';
  if (CAD.has(ext)) return 'cad';
  if (DESIGN.has(ext)) return 'design';
  if (VIDEO.has(ext)) return 'video';
  if (AUDIO.has(ext)) return 'audio';
  if (ARCHIVE.has(ext)) return 'archive';
  return 'file';
}

/** The browser href for a web location. Bare domains get an https scheme. */
function hrefOf(path: string, kind: InspectorLocationKind): string | undefined {
  if (kind !== 'url') return undefined;
  return /^https?:\/\//i.test(path) ? path : `https://${path}`;
}

/**
 * Turns a Task's locationPath into the inspector's Where block: media kind, open target, and an image
 * preview URL when the path is a local image file.
 */
export function presentLocation(path: string): InspectorLocation {
  const kind = kindOf(path);
  const media = mediaOf(path, kind);
  const href = hrefOf(path, kind);
  return {
    path,
    kind,
    media,
    ...(href === undefined ? {} : { href }),
    ...(kind === 'file' && media === 'image' ? { previewSrc: localFilePreviewUrl(path) } : {}),
    canReveal: kind === 'file',
  };
}
