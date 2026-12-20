import { checkSavedTread } from './calibration';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { previewFrame, PreviewProps } from './preview';
import { colors } from '../../theme';
import { compose, loadRaster } from './composite.web';

export default function WheelPreview({ photo: saved, proposedSize, options, width, uri, focus, onError }: PreviewProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [image, setImage] = useState<ImageData>();
  const photo = useMemo(() => checkSavedTread(saved, image), [saved, image]);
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
        ctx.putImageData(compose(image, photo, proposedSize, options), 0, 0);
      } catch {
        onError();
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [photo, proposedSize, options, image, onError]);

  const { height, image: frame } = previewFrame(photo, width, focus);
  return (
    <View style={{ width, height, overflow: 'hidden', borderRadius: 14,
      alignItems: 'center', justifyContent: 'center', backgroundColor: colors.inputBg }}>
      {!image ? <Text style={{ color: colors.textDim }}>Loading photo…</Text> : (
        <canvas ref={ref} width={image.width} height={image.height}
          aria-label={proposedSize ? 'Tire preview ' + proposedSize : 'Original vehicle photo'}
          style={{ position: 'absolute', pointerEvents: 'none',
            ...frame }} />
      )}
    </View>
  );
}
