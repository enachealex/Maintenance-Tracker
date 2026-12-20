import { geometryOf, parseTireSize } from '../../core/fitment';
import { placements, Raster, remapWheel, wheelBounds, wheelMapping } from '../../core/fitment/remap';
import { checkSavedTread } from './calibration';
import { projection } from '../../core/fitment/stance';
import type { VehiclePhoto, WheelOptions } from '../../core/types';

/** Decoded pixels live only in the preview and export, never in a build. */
export type RenderOptions = WheelOptions & { face?: Raster };

export interface PreviewProps {
  photo: VehiclePhoto;
  proposedSize: string | null;
  options?: RenderOptions;
  width: number;
  uri: string;
  focus?: number;
  onError: () => void;
}

/** Keep the same crop when switching between the photograph and the preview. */
export function previewFrame(photo: VehiclePhoto, width: number, focus?: number) {
  const cal = photo.calibration;
  const wheel = focus == null ? undefined : placements(cal)[focus];
  const size = parseTireSize(photo.fittedTireSize);
  const height = wheel ? width * 0.79 : width * cal.imageHeight / cal.imageWidth;
  const k = wheel && size
    ? Math.max(width / cal.imageWidth, height / cal.imageHeight,
        height * 0.73 / (geometryOf(size).overallDiameterIn * wheel.pixelsPerInch))
    : width / cal.imageWidth;
  const align = (center: number, extent: number, frame: number) =>
    Math.min(0, Math.max(frame - extent * k, frame / 2 - center * k));
  return { height, image: {
    width: cal.imageWidth * k, height: cal.imageHeight * k,
    left: wheel ? align(wheel.centerX, cal.imageWidth, width) : 0,
    top: wheel ? align(wheel.centerY, cal.imageHeight, height) : 0,
  } };
}

/** Both platforms and both export paths sample the same untouched source. */
export function composeRaster(original: Raster, photo: VehiclePhoto, size: string, options?: RenderOptions) {
  const fitted = parseTireSize(photo.fittedTireSize);
  const proposed = parseTireSize(size);
  if (!fitted || !proposed) throw new Error('Incomplete tire size');
  const data = original.data.slice();
  const scale = original.width / photo.calibration.imageWidth;
  const checked = checkSavedTread(photo, original);
  const setup = projection(checked, options);
  const bounds = placements(checked.calibration).map(point => {
    const m = wheelMapping(point, fitted, proposed, scale, setup);
    remapWheel(original, data, m, options?.face);
    return wheelBounds(original, m);
  });
  return { width: original.width, height: original.height, data, bounds };
}
