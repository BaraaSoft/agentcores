import { deflateSync } from 'node:zlib';

/** A rectangle in screenshot pixels, as [x0, y0, x1, y1] with the right and bottom edges excluded. */
export type Box = readonly [number, number, number, number];

export interface SyntheticScreen {
  readonly box: Box;
  readonly centre: { readonly x: number; readonly y: number };
  readonly base64: string;
}

const MENU_BAR_HEIGHT = 28;
const MENU_BAR = [235, 235, 240];
const BUTTON = [0, 122, 255];
const DESKTOP = [24, 24, 28];

/**
 * A screen with one blue button at a known place, drawn here rather than captured, so a grounding test can
 * score an answer against the truth. The button is a flat colour block: a model that reads it wrongly has
 * misread the coordinate space, not the picture.
 */
export function syntheticScreen(width: number, height: number, box: Box): SyntheticScreen {
  const [x0, y0, x1, y1] = box;
  const stride = 1 + width * 3;
  const raw = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const inButton = x >= x0 && x < x1 && y >= y0 && y < y1;
      const colour = y < MENU_BAR_HEIGHT ? MENU_BAR : inButton ? BUTTON : DESKTOP;
      raw.set(colour, y * stride + 1 + x * 3);
    }
  }
  return {
    box,
    centre: { x: Math.round((x0 + x1) / 2), y: Math.round((y0 + y1) / 2) },
    base64: encodePng(width, height, raw).toString('base64'),
  };
}

export const hits = (point: { x: number; y: number }, [x0, y0, x1, y1]: Box): boolean =>
  point.x >= x0 && point.x < x1 && point.y >= y0 && point.y < y1;

export const distanceTo = (point: { x: number; y: number }, { x, y }: { x: number; y: number }): number =>
  Math.hypot(point.x - x, point.y - y);

/** A truecolour PNG with no filtering, which is enough for flat colour blocks. */
function encodePng(width: number, height: number, raw: Buffer): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buffer: Buffer): number {
  let c = 0xffffffff;
  for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
