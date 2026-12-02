import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { spawnSync } from 'node:child_process';
import { createReadStream, existsSync, statSync, type ReadStream } from 'node:fs';
import { dirname, extname, resolve } from 'node:path';

const IMAGE_TYPES: Readonly<Record<string, string>> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.bmp': 'image/bmp',
};

/**
 * Serves a local image for the inspector preview, and reveals a path in the machine's file manager.
 * Both only accept an absolute path that already exists on disk.
 */
@Injectable()
export class LocalFilesApiService {
  /**
   * Shows the path in the file manager: a file is selected inside its parent folder, and a folder opens.
   */
  reveal(path: string): { ok: true } {
    const absolute = this.requireExistingPath(path);
    this.revealInFileManager(absolute);
    return { ok: true };
  }

  /** Streams an image file for an `<img>` in the inspector. Non-image paths are refused. */
  preview(path: string): { stream: ReadStream; mediaType: string } {
    const absolute = this.requireExistingPath(path);
    const mediaType = statSync(absolute).isFile() ? IMAGE_TYPES[extname(absolute).toLowerCase()] : undefined;
    if (mediaType === undefined) {
      throw new BadRequestException('Only image files can be previewed');
    }
    return { stream: createReadStream(absolute), mediaType };
  }

  private requireExistingPath(raw: string): string {
    const trimmed = raw.trim();
    if (!this.isAbsolutePath(trimmed)) {
      throw new BadRequestException('The path must be absolute');
    }
    const absolute = resolve(trimmed);
    if (!existsSync(absolute)) {
      throw new NotFoundException('That path is not on this machine');
    }
    return absolute;
  }

  private isAbsolutePath(path: string): boolean {
    return path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path);
  }

  private revealInFileManager(absolutePath: string): void {
    const isFolder = statSync(absolutePath).isDirectory();
    if (process.platform === 'darwin') {
      spawnSync('open', isFolder ? [absolutePath] : ['-R', absolutePath], { stdio: 'ignore' });
      return;
    }
    if (process.platform === 'win32') {
      spawnSync('explorer', isFolder ? [absolutePath] : [`/select,${absolutePath}`], { stdio: 'ignore' });
      return;
    }
    spawnSync('xdg-open', [isFolder ? absolutePath : dirname(absolutePath)], { stdio: 'ignore' });
  }
}
