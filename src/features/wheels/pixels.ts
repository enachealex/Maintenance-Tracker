import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { averagePixels, useSourcePixels } from './analysisPixels';
import { decodeAnalysisPng } from './pngPixels';
import type { ImageDataLike } from '../../core/fitment';

/** Decode only a small local copy. Never pass the original camera file to the JS decoder. */
export async function readImagePixels(uri: string, maxEdge: number, source?: { width: number; height: number }): Promise<ImageDataLike | null> {
  const edge = source && useSourcePixels(source.width, source.height, maxEdge)
    ? Math.max(source.width, source.height) : maxEdge;
  const context = ImageManipulator.manipulate(uri, { maxWidth: edge, maxHeight: edge });
  try {
    const image = await context.renderAsync();
    try {
      if (image.width > edge || image.height > edge || image.width * image.height > 1_500_000) return null;
      // A second JPEG pass changes the few pixels that define a distant rim.
      const result = await image.saveAsync({ format: SaveFormat.PNG });
      const file = new File(result.uri);
      try {
        const pixels = decodeAnalysisPng(await file.bytes());
        return edge > maxEdge ? averagePixels(pixels, maxEdge) : pixels;
      } finally {
        if (file.exists) await file.delete();
      }
    } finally {
      image.release();
    }
  } finally {
    context.release();
  }
}

export async function loadPreviewRaster(uri: string, maxEdge = 1152) {
  // Limit both decoding and the reusable source raster on mobile.
  const pixels = await readImagePixels(uri, maxEdge);
  if (!pixels) throw new Error('Preview photo could not be resized');
  return { width: pixels.width, height: pixels.height, data: new Uint8ClampedArray(pixels.data) };
}
