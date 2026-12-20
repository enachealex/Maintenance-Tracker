import type { RenderOptions } from './preview';
import { parseTireSize } from '../../core/fitment';
import { compose, loadRaster } from './composite.web';
import { resolvePhotoUri } from '../../core/photoStore';
import { optionLabel } from '../../core/fitment/stance';
import { VehiclePhoto } from '../../core/types';

/**
 * Share the composite as an image — web implementation.
 *
 * The preview's layer recipe is redrawn onto a canvas at full image
 * resolution, so the shared picture is sharper than the on-screen preview.
 * Canvas re-encoding also strips EXIF (GPS included) by construction — the
 * plan's requirement to scrub metadata at the share boundary comes free.
 *
 * Web Share API where available (mobile browsers), download fallback
 * elsewhere. Nothing is uploaded anywhere by us either way — decision 9.
 */
export async function shareBuild(
  photo: VehiclePhoto,
  proposedSize: string,
  options?: RenderOptions,
): Promise<'shared' | 'downloaded' | 'failed' | 'cancelled'> {
  try {
    const fitted = parseTireSize(photo.fittedTireSize);
    const proposed = parseTireSize(proposedSize);
    const uri = await resolvePhotoUri(photo.uri);
    if (!fitted || !proposed || !uri) return 'failed';

    const pixels = compose(await loadRaster(uri), photo, proposedSize, options);
    const W = pixels.width;
    const H = pixels.height;
    const FOOTER = Math.max(48, Math.round(H * 0.08));
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H + FOOTER;
    const ctx = canvas.getContext('2d');
    if (!ctx) return 'failed';
    ctx.putImageData(pixels, 0, 0);

    const label = optionLabel(options);
    const summary = `${photo.fittedTireSize} → ${proposedSize}`;
    ctx.fillStyle = '#0F1420';
    ctx.fillRect(0, H, W, FOOTER);
    ctx.fillStyle = '#EDF1F7';
    ctx.font = `600 ${Math.round(FOOTER * 0.42)}px system-ui, sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.fillText(
      label ? summary + '  ·  ' + label : summary,
      Math.round(W * 0.03),
      H + FOOTER / 2, W * 0.94,
    );

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.9),
    );
    if (!blob) return 'failed';

    const file = new File([blob], `tire-preview-${proposedSize.replace(/[^\w]/g, '-')}.jpg`, {
      type: 'image/jpeg',
    });
    const nav = navigator as Navigator & {
      canShare?: (data: { files: File[] }) => boolean;
      share?: (data: { files: File[]; title?: string }) => Promise<void>;
    };
    if (nav.canShare?.({ files: [file] }) && nav.share) {
      try {
        await nav.share({ files: [file], title: 'Tire size preview' });
        return 'shared';
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') return 'cancelled';
        // A browser without file sharing can still download the preview.
      }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    return 'downloaded';
  } catch {
    return 'failed';
  }
}
