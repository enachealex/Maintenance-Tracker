/**
 * Pixel access for wheel auto-detection — web implementation.
 *
 * Draws the picked image onto an offscreen canvas at a working resolution
 * and hands back the RGBA bytes plus the image's natural size, so detected
 * coordinates can be mapped into image space.
 */

import type { ImageDataLike } from '../../core/fitment';
import { averagePixels, useSourcePixels } from './analysisPixels';

// Skip detection averaging for product photos so their alpha channel survives.
export { loadRaster as loadPreviewRaster } from './composite.web';

export interface PixelRead extends ImageDataLike {
  /** The source image's natural dimensions, for mapping back. */
  naturalWidth: number;
  naturalHeight: number;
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
    const average = useSourcePixels(naturalWidth, naturalHeight, maxEdge);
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
