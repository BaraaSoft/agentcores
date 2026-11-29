import type { CapturedImage } from './types/captured-image';
import type { Size } from './types/size';

/**
 * Resizes captured images so they fit the model's image limits.
 * Implementations wrap an image library (e.g. sharp).
 */
export interface ImageProcessor {
  /** Pixel size of an encoded image. */
  getSize(image: CapturedImage): Promise<Size>;

  /** Scales the image to exactly `size`. Used for full screenshots, whose size must never change mid-task. */
  resize(image: CapturedImage, size: Size): Promise<CapturedImage>;

  /**
   * Scales the image up or down, keeping its aspect ratio, to the largest size that fits inside `box`.
   * Used for zoom, whose small crops are enlarged so fine details become legible to the model.
   */
  scaleToFit(image: CapturedImage, box: Size): Promise<CapturedImage>;

  /**
   * Re-encodes the image as JPEG, at `quality` from 1 to 100 and at `scale` of its width. Returns the bytes
   * alone, because the caller asked for JPEG and so already knows the media type.
   *
   * It exists for the screenshots a conversation keeps only as history. Those have to be small, since a model
   * server caps how large one request may be, and they no longer have to be sharp.
   */
  toJpeg(image: CapturedImage, options: { quality: number; scale: number }): Promise<Buffer>;
}
