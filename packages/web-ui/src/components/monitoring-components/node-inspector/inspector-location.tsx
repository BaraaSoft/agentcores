import type { Theme } from '@emotion/react';
import styled from '@emotion/styled';
import {
  ArrowUpRight,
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

/** The Where card of the inspector, plus the callback that shows a local path in the file manager. */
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

const Card = styled.div`
  overflow: hidden;
  border: 1px solid ${({ theme }) => theme.glass.edge};
  border-radius: ${({ theme }) => theme.radius.lg};
  background: ${({ theme }) => theme.color.hover};
`;

/** The preview sits flush inside the card, so its own frame gives way to the card's. */
const PreviewSlot = styled.div`
  border-bottom: 1px solid ${({ theme }) => theme.glass.edge};
  & > button {
    border: 0;
    border-radius: 0;
  }
`;

/** The clickable footer. It is a button for a file and an anchor for a URL, so both get the same shape. */
const rowStyles = (theme: Theme): string => `
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-width: 0;
  padding: 9px 10px;
  border: 0;
  background: transparent;
  color: inherit;
  text-align: left;
  text-decoration: none;
  &:hover,
  &:focus-visible {
    background: ${theme.color.selected};
  }
  &:hover [data-open-hint],
  &:focus-visible [data-open-hint] {
    color: ${theme.color.accentText};
  }
`;

const RowButton = styled.button`
  ${({ theme }) => rowStyles(theme)};
  font: inherit;
  cursor: pointer;
  &:disabled {
    cursor: default;
    background: transparent;
  }
`;

const RowLink = styled.a`
  ${({ theme }) => rowStyles(theme)};
`;

const IconTile = styled.span`
  display: grid;
  place-items: center;
  flex-shrink: 0;
  width: 30px;
  height: 30px;
  border: 1px solid ${({ theme }) => theme.glass.edge};
  border-radius: ${({ theme }) => theme.radius.md};
  background: ${({ theme }) => theme.color.surfaceRaised};
  color: ${({ theme }) => theme.color.textMuted};
`;

const Lines = styled.span`
  display: flex;
  flex-direction: column;
  gap: 1px;
  flex: 1;
  min-width: 0;
`;

const Name = styled.span`
  overflow: hidden;
  color: ${({ theme }) => theme.color.text};
  font-size: ${({ theme }) => theme.font.size.sm};
  font-weight: ${({ theme }) => theme.font.weight.medium};
  line-height: 1.3;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const Parent = styled.span`
  overflow: hidden;
  color: ${({ theme }) => theme.color.textFaint};
  font-size: 11px;
  line-height: 1.35;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const Tag = styled.span`
  flex-shrink: 0;
  padding: 2px 5px;
  border-radius: ${({ theme }) => theme.radius.sm};
  background: ${({ theme }) => theme.color.selected};
  color: ${({ theme }) => theme.color.textMuted};
  font-family: ${({ theme }) => theme.font.mono};
  font-size: 9px;
  font-weight: ${({ theme }) => theme.font.weight.semibold};
  letter-spacing: 0.08em;
`;

const Action = styled.span`
  flex-shrink: 0;
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  color: ${({ theme }) => theme.color.textFaint};
  transition: color 0.14s ease;
`;

/**
 * The Where section as one media card: an image preview on top when the file is an image, and a row with
 * the media icon, the name, the folder that holds it, its type tag, and the control that opens it.
 */
export function InspectorLocation({ location, onReveal }: InspectorLocationProps) {
  const Icon = MEDIA_ICONS[location.media];
  const body = (
    <>
      <IconTile aria-hidden>
        <Icon size={15} strokeWidth={2} />
      </IconTile>
      <Lines>
        <Name>{location.name}</Name>
        {location.parent !== undefined && <Parent>{location.parent}</Parent>}
      </Lines>
      {location.tag !== '' && <Tag>{location.tag}</Tag>}
      {(location.href !== undefined || location.canReveal) && (
        <Action data-open-hint aria-hidden>
          {location.href === undefined ? <FolderOpen size={14} /> : <ArrowUpRight size={14} />}
        </Action>
      )}
    </>
  );
  return (
    <Card>
      {location.previewSrc !== undefined && (
        <InspectorImage src={location.previewSrc} alt={`Preview of ${location.name}`} frame={(image) => <PreviewSlot>{image}</PreviewSlot>} />
      )}
      {location.href === undefined ? (
        <RowButton type="button" disabled={!location.canReveal} title={location.path} onClick={() => onReveal(location.path)}>
          {body}
        </RowButton>
      ) : (
        <RowLink href={location.href} target="_blank" rel="noreferrer" title={location.path}>
          {body}
        </RowLink>
      )}
    </Card>
  );
}
