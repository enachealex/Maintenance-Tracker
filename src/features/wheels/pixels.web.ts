/**
 * Pixel access for wheel auto-detection — web implementation.
 *
 * Draws the picked image onto an offscreen canvas at a working resolution
 * and hands back the RGBA bytes plus the image's natural size, so detected
 * coordinates can be mapped into image space.
 */

import type { ImageDataLike } from '../../core/fitment';

export interface PixelRead extends ImageDataLike {
  /** The source image's natural dimensions, for mapping back. */
  naturalWidth: number;
  naturalHeight: number;
}

// When the input is only slightly larger than the analysis grid, canvas
// interpolation can erase a one-pixel lip. Count each source pixel once.
// The fourth accumulator holds the bin size. Detection ignores alpha.
export function averagePixels({ width: w, height: h, data: original }: ImageDataLike, maxEdge: number) {
  const scale = Math.min(1, maxEdge / Math.max(w, h));
  const width = Math.max(1, Math.round(w * scale)), height = Math.max(1, Math.round(h * scale));
  const data = new Uint8ClampedArray(width * height * 4);
  const sums = new Uint32Array(data.length);
  for (let y = 0; y < h; y++) {
    const row = Math.floor((y + 0.5) * height / h) * width;
    for (let x = 0; x < w; x++) {
      const i = (row + Math.floor((x + 0.5) * width / w)) * 4;
      const j = (y * w + x) * 4;
      sums[i] += original[j];
      sums[i + 1] += original[j + 1];
      sums[i + 2] += original[j + 2];
      sums[i + 3]++;
    }
  }
  for (let i = 0; i < data.length; i += 4) {
    for (let k = i; k < i + 3; k++) data[k] = sums[k] / sums[i + 3];
    data[i + 3] = 255;
  }
  return { width, height, data };
}

export async function readImagePixels(uri: string, maxEdge: number): Promise<PixelRead | null> {
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = uri;
    await img.decode();
    const naturalWidth = img.naturalWidth || img.width;
    const naturalHeight = img.naturalHeight || img.height;
    if (!naturalWidth || !naturalHeight) return null;
    const scale = Math.min(1, maxEdge / Math.max(naturalWidth, naturalHeight));
    const width = Math.max(1, Math.round(naturalWidth * scale));
    const height = Math.max(1, Math.round(naturalHeight * scale));
    const canvas = document.createElement('canvas');
    // Keep the source pixels for medium-sized photos so thin spokes are
    // not blurred away. Bound the full-size canvas to about 1.5 MP.
    const average = scale < 1 && scale >= 1 / 3 && naturalWidth * naturalHeight <= 1_500_000;
    canvas.width = average ? naturalWidth : width;
    canvas.height = average ? naturalHeight : height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    // Preserve thin rim lips and average out spokes when shrinking phone photos.
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const source = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const pixels = average ? averagePixels(source, maxEdge) : source;
    return { width, height, data: pixels.data, naturalWidth, naturalHeight };
  } catch {
    // Tainted canvas, revoked blob, decode failure — auto-detect just
    // doesn't happen and the manual taps take over.
    return null;
  }
}
