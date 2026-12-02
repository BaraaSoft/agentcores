import { BadRequestException, NotFoundException } from '@nestjs/common';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LocalFilesApiService } from '../local-files-api.service';

describe('LocalFilesApiService', () => {
  const service = new LocalFilesApiService();
  const dir = mkdtempSync(join(tmpdir(), 'local-files-'));
  const imagePath = join(dir, 'banner.png');
  const textPath = join(dir, 'notes.txt');

  beforeAll(() => {
    writeFileSync(imagePath, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    writeFileSync(textPath, 'hello');
  });

  it('streams a local image for preview', () => {
    const { mediaType, stream } = service.preview(imagePath);
    expect(mediaType).toBe('image/png');
    stream.destroy();
  });

  it('refuses a non-image preview', () => {
    expect(() => service.preview(textPath)).toThrow(BadRequestException);
  });

  it('refuses a relative path', () => {
    expect(() => service.preview('relative/banner.png')).toThrow(BadRequestException);
  });

  it('refuses a missing file', () => {
    expect(() => service.preview(join(dir, 'missing.png'))).toThrow(NotFoundException);
  });

  it('refuses to preview a folder', () => {
    expect(() => service.preview(dir)).toThrow(BadRequestException);
  });

  // `reveal` is not called with a real path here, because it would open the file manager on the dev machine.
  it('checks the path before it reveals anything', () => {
    expect(() => service.reveal('relative/file.txt')).toThrow(BadRequestException);
    expect(() => service.reveal(join(dir, 'missing.txt'))).toThrow(NotFoundException);
  });
});
