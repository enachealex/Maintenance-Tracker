import { convertIndexedToRgb, decode } from 'fast-png';
import type { ImageDataLike } from '../../core/fitment';

/** Only called on the bounded PNG produced by the native image manipulator. */
export function decodeAnalysisPng(bytes: Uint8Array): ImageDataLike {
  const png = decode(bytes);
  const { width, height } = png;
  const pixels = png.palette ? convertIndexedToRgb(png) : png.data;
  const channels = png.palette ? png.palette[0].length : png.channels;
  if (channels === 4 && !(pixels instanceof Uint16Array)) return { width, height, data: pixels };
  if (pixels.length !== width * height * channels) throw new Error('Unsupported PNG depth');
  // Native encoders can omit alpha, use grayscale or preserve a 16-bit source.
  const shift = pixels instanceof Uint16Array ? 8 : 0;
  const data = new Uint8Array(width * height * 4);
  for (let i = 0, j = 0; i < pixels.length; i += channels, j += 4) {
    data[j] = pixels[i] >> shift;
    data[j + 1] = channels >= 3 ? pixels[i + 1] >> shift : data[j];
    data[j + 2] = channels >= 3 ? pixels[i + 2] >> shift : data[j];
    data[j + 3] = channels % 2 === 0 ? pixels[i + channels - 1] >> shift : 255;
  }
  return { width, height, data };
}
