import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { decode } from 'jpeg-js';
import type { ImageDataLike } from '../../core/fitment';

/** Decode only a small local copy. Never pass the original camera file to the JS decoder. */
export async function readImagePixels(uri: string, maxEdge: number): Promise<ImageDataLike | null> {
  const context = ImageManipulator.manipulate(uri, { maxWidth: maxEdge, maxHeight: maxEdge });
  try {
    const image = await context.renderAsync();
    try {
      const result = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.95 });
      const file = new File(result.uri);
      try {
        return decode(await file.bytes(), { useTArray: true, maxResolutionInMP: 1, maxMemoryUsageInMB: 32 });
      } finally {
        if (file.exists) file.delete();
      }
    } finally {
      image.release();
    }
  } finally {
    context.release();
  }
}
