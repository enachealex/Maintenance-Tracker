import type { RenderOptions } from './preview';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { encode } from 'fast-png';
import type { VehiclePhoto } from '../../core/types';
import { loadPreviewRaster } from './pixels';
import { composeRaster } from './preview';

/** Render the full vehicle even if the viewer is zoomed or still updating.
 * Only re-encoded pixels are shared. Camera metadata stays on the device. */
export async function shareBuild(photo: VehiclePhoto, size: string, options?: RenderOptions):
  Promise<'shared' | 'downloaded' | 'failed'> {
  try {
    if (!(await Sharing.isAvailableAsync())) return 'failed';
    const raster = composeRaster(await loadPreviewRaster(photo.uri), photo, size, options);
    const file = new File(Paths.cache, `wheel-preview-${Date.now()}.png`);
    await file.write(encode(raster, { zlib: { level: 1 } }));
    try {
      await Sharing.shareAsync(file.uri, { mimeType: 'image/png', UTI: 'public.png' });
      return 'shared';
    } finally {
      if (file.exists) await file.delete();
    }
  } catch {
    return 'failed';
  }
}
