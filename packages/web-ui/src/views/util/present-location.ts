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

/** The last segment of a path, which is the file or folder name. */
function lastSegment(path: string): string {
  const parts = path.split(/[\\/]/).filter((part) => part !== '');
  return parts[parts.length - 1] ?? path;
}

/** How many folder names the second line keeps. The whole path still travels in `path`, for the tooltip. */
const PARENT_SEGMENTS = 2;

/**
 * The folder that holds the file, shortened to its last two names, because the end of a path says where the
 * file is and the start rarely does. A longer path keeps a leading ellipsis: `…/Downloads/AgentCores Launch`.
 */
function parentPath(path: string): string {
  const parts = path.split(/[\\/]/).filter((part) => part !== '');
  const folders = parts.slice(0, -1);
  if (folders.length === 0) return '';
  const kept = folders.slice(-PARENT_SEGMENTS).join('/');
  return folders.length > PARENT_SEGMENTS ? `…/${kept}` : `/${kept}`;
}

/** The file extension of a path, lower case, without the dot. Empty when there is none. */
function extensionOf(path: string): string {
  const base = lastSegment(path);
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

/** The two lines of the card: the name people read first, and the quieter address under it. */
function linesOf(path: string, kind: InspectorLocationKind): { name: string; parent: string } {
  if (kind === 'place') return { name: path, parent: '' };
  if (kind === 'url') {
    const withoutScheme = path.replace(/^https?:\/\//i, '');
    const slash = withoutScheme.indexOf('/');
    return slash === -1 ? { name: withoutScheme, parent: '' } : { name: withoutScheme.slice(0, slash), parent: withoutScheme.slice(slash) };
  }
  return { name: lastSegment(path), parent: parentPath(path) };
}

/** The short tag on the right of the card: the extension for a file, or the kind for everything else. */
function tagOf(path: string, kind: InspectorLocationKind, media: InspectorMediaKind): string {
  const ext = extensionOf(path);
  if (kind === 'file') return media === 'folder' ? 'FOLDER' : ext.toUpperCase();
  return kind === 'url' ? 'LINK' : 'PLACE';
}

/**
 * Turns a Task's locationPath into the inspector's Where card: the name, the folder under it, the media
 * kind, how to open it, and an image preview when the path is a local image file.
 */
export function presentLocation(path: string): InspectorLocation {
  const kind = kindOf(path);
  const media = mediaOf(path, kind);
  const href = hrefOf(path, kind);
  const { name, parent } = linesOf(path, kind);
  return {
    path,
    name,
    ...(parent === '' ? {} : { parent }),
    tag: tagOf(path, kind, media),
    kind,
    media,
    ...(href === undefined ? {} : { href }),
    ...(kind === 'file' && media === 'image' ? { previewSrc: localFilePreviewUrl(path) } : {}),
    canReveal: kind === 'file',
  };
}
