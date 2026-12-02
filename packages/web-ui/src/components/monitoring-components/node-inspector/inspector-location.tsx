import styled from '@emotion/styled';
import {
  Box,
  File,
  FileArchive,
  FileAudio,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileType2,
  Film,
  Folder,
  FolderOpen,
  Globe,
  MapPin,
  Palette,
  type LucideIcon,
} from 'lucide-react';
import type { InspectorLocation as Location, InspectorMediaKind } from '../types/inspector-location';
import { InspectorImage } from './inspector-image';

/** The Where block of the inspector, plus the callback that reveals a local file. */
export interface InspectorLocationProps {
  readonly location: Location;
  readonly onReveal: (path: string) => void;
}

const MEDIA_ICONS: Record<InspectorMediaKind, LucideIcon> = {
  folder: Folder,
  image: FileImage,
  pdf: FileType2,
  spreadsheet: FileSpreadsheet,
  document: FileText,
  text: FileCode2,
  cad: Box,
  design: Palette,
  video: Film,
  audio: FileAudio,
  archive: FileArchive,
  web: Globe,
  place: MapPin,
  file: File,
};

const MEDIA_LABELS: Record<InspectorMediaKind, string> = {
  folder: 'Folder',
  image: 'Image',
  pdf: 'PDF',
  spreadsheet: 'Spreadsheet',
  document: 'Document',
  text: 'Text file',
  cad: 'CAD design',
  design: 'Design file',
  video: 'Video',
  audio: 'Audio',
  archive: 'Archive',
  web: 'Web page',
  place: 'Place',
  file: 'File',
};

const Stack = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${({ theme }) => theme.space(3)};
`;

const Row = styled.div`
  display: flex;
  align-items: flex-start;
  gap: ${({ theme }) => theme.space(2.5)};
  min-width: 0;
`;

const IconTile = styled.span`
  display: grid;
  place-items: center;
  flex-shrink: 0;
  width: 28px;
  height: 28px;
  margin-top: 1px;
  border: 1px solid ${({ theme }) => theme.glass.edge};
  border-radius: ${({ theme }) => theme.radius.md};
  background: ${({ theme }) => theme.color.hover};
  color: ${({ theme }) => theme.color.textMuted};
`;

const PathColumn = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  flex: 1;
`;

const MediaLabel = styled.span`
  color: ${({ theme }) => theme.color.textFaint};
  font-family: ${({ theme }) => theme.font.mono};
  font-size: 10px;
  font-weight: ${({ theme }) => theme.font.weight.semibold};
  letter-spacing: 0.1em;
  text-transform: uppercase;
`;

const PathButton = styled.button`
  display: inline-flex;
  align-items: flex-start;
  gap: 6px;
  max-width: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  color: ${({ theme }) => theme.color.accentText};
  font: inherit;
  font-size: ${({ theme }) => theme.font.size.sm};
  line-height: 1.45;
  text-align: left;
  cursor: pointer;
  &:hover {
    text-decoration: underline;
  }
  &:disabled {
    color: ${({ theme }) => theme.color.text};
    cursor: default;
    text-decoration: none;
  }
`;

const PathLink = styled.a`
  display: inline-flex;
  align-items: flex-start;
  gap: 6px;
  max-width: 100%;
  color: ${({ theme }) => theme.color.accentText};
  font-size: ${({ theme }) => theme.font.size.sm};
  line-height: 1.45;
  text-decoration: none;
  overflow-wrap: anywhere;
  &:hover {
    text-decoration: underline;
  }
`;

const PathText = styled.span`
  overflow-wrap: anywhere;
`;

const OpenHint = styled.span`
  flex-shrink: 0;
  margin-top: 2px;
  color: ${({ theme }) => theme.color.textFaint};
`;

/**
 * The Where section: a media icon, a clickable path (opens the web page or reveals the file), and a fitted
 * image preview when the path is a local image.
 */
export function InspectorLocation({ location, onReveal }: InspectorLocationProps) {
  const Icon = MEDIA_ICONS[location.media];
  const pathControl =
    location.href !== undefined ? (
      <PathLink href={location.href} target="_blank" rel="noreferrer" title="Open in the browser">
        <PathText>{location.path}</PathText>
        <OpenHint aria-hidden>
          <Globe size={12} />
        </OpenHint>
      </PathLink>
    ) : (
      <PathButton
        type="button"
        disabled={!location.canReveal}
        title={location.canReveal ? (location.media === 'folder' ? 'Open in the file manager' : 'Reveal in the file manager') : undefined}
        onClick={() => onReveal(location.path)}
      >
        <PathText>{location.path}</PathText>
        {location.canReveal && (
          <OpenHint aria-hidden>
            <FolderOpen size={12} />
          </OpenHint>
        )}
      </PathButton>
    );
  return (
    <Stack>
      <Row>
        <IconTile aria-hidden>
          <Icon size={14} strokeWidth={2} />
        </IconTile>
        <PathColumn>
          <MediaLabel>{MEDIA_LABELS[location.media]}</MediaLabel>
          {pathControl}
        </PathColumn>
      </Row>
      {location.previewSrc !== undefined && (
        <InspectorImage
          src={location.previewSrc}
          alt={`Preview of ${location.path}`}
          frame={(image) => image}
        />
      )}
    </Stack>
  );
}
