import type { RenderOptions } from './preview';
import { VehiclePhoto } from '../../core/types';
import { composeRaster } from './preview';

export async function loadRaster(uri: string, maxEdge = 1600): Promise<ImageData> {
  const image = new Image();
  image.src = uri;
  await image.decode();
  const k = Math.min(1, maxEdge / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.naturalWidth * k));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * k));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

/** Shared by the interactive preview and exported image. */
export function compose(original: ImageData, photo: VehiclePhoto, proposedSize: string | null, options?: RenderOptions) {
  if (!proposedSize) return original;
  const out = composeRaster(original, photo, proposedSize, options);
  return new ImageData(out.data, out.width, out.height);
}
