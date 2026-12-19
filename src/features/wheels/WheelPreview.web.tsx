import React, { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { geometryOf, parseTireSize } from '../../core/fitment';
import { placements } from '../../core/fitment/remap';
import { VehiclePhoto } from '../../core/types';
import { colors } from '../../theme';
import { compose, loadRaster } from './composite.web';

export default function WheelPreview({ photo, proposedSize, width, uri, focus, onError }: {
  photo: VehiclePhoto;
  proposedSize: string | null;
  width: number;
  uri: string;
  focus?: number;
  onError: () => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [image, setImage] = useState<ImageData>();
  useEffect(() => {
    let active = true;
    loadRaster(uri).then((raster) => {
      if (active) setImage(raster);
    }, () => { if (active) onError(); });
    return () => { active = false; };
  }, [uri, onError]);

  useEffect(() => {
    if (!image) return;
    const frame = requestAnimationFrame(() => {
      const ctx = ref.current?.getContext('2d');
      if (!ctx) return onError();
      try {
        ctx.putImageData(compose(image, photo, proposedSize), 0, 0);
      } catch {
        onError();
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [photo, proposedSize, image, onError]);

  const cal = photo.calibration;
  const wheel = focus == null ? undefined : placements(cal)[focus];
  const size = parseTireSize(photo.fittedTireSize);
  const height = wheel ? width * 0.79 : width * cal.imageHeight / cal.imageWidth;
  // Crop by positioning a single full-resolution canvas. Switching sizes or
  // holding the original keeps exactly the same centre and magnification.
  const k = wheel && size
    ? Math.max(width / cal.imageWidth, height / cal.imageHeight,
        height * 0.73 / (geometryOf(size).overallDiameterIn * wheel.pixelsPerInch))
    : width / cal.imageWidth;
  const align = (center: number, extent: number, frame: number) =>
    Math.min(0, Math.max(frame - extent * k, frame / 2 - center * k));
  return (
    <View style={{ width, height, overflow: 'hidden', borderRadius: 14,
      alignItems: 'center', justifyContent: 'center', backgroundColor: colors.inputBg }}>
      {!image ? <Text style={{ color: colors.textDim }}>Loading photo…</Text> : (
        <canvas ref={ref} width={image.width} height={image.height}
          aria-label={proposedSize ? 'Tire preview ' + proposedSize : 'Original vehicle photo'}
          style={{ position: 'absolute', pointerEvents: 'none',
            width: cal.imageWidth * k, height: cal.imageHeight * k,
            left: wheel ? align(wheel.centerX, cal.imageWidth, width) : 0,
            top: wheel ? align(wheel.centerY, cal.imageHeight, height) : 0 }} />
      )}
    </View>
  );
}
