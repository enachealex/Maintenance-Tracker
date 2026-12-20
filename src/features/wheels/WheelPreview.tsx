import { checkSavedTread } from './calibration';
import React, { useEffect, useMemo, useState } from 'react';
import { Image, Text, View } from 'react-native';
import { encode } from 'fast-png';
import { fromByteArray } from 'base64-js';
import { colors } from '../../theme';
import type { Raster } from '../../core/fitment/remap';
import { loadPreviewRaster } from './pixels';
import { composeRaster, previewFrame, PreviewProps } from './preview';

// Only encode the small changed rectangles, even when the original is a
// multi-megapixel camera photo. Keep the surrounding vehicle at full quality.
function patches(result: ReturnType<typeof composeRaster>) {
  return result.bounds.flatMap(({ left, top, right, bottom }) => {
    const width = right - left, height = bottom - top;
    if (width <= 0 || height <= 0) return [];
    const data = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
      const start = ((top + y) * result.width + left) * 4;
      data.set(result.data.subarray(start, start + width * 4), y * width * 4);
    }
    const bytes = encode({ width, height, data }, { zlib: { level: 1 } });
    return [{ left, top, width, height, uri: 'data:image/png;base64,' + fromByteArray(bytes) }];
  });
}

export default function WheelPreview({ photo: saved, proposedSize, options, width, uri, focus, onError }: PreviewProps) {
  const [source, setSource] = useState<Raster>();
  const [layers, setLayers] = useState<ReturnType<typeof patches>>([]);
  const [failed, setFailed] = useState(false);
  const photo = useMemo(() => checkSavedTread(saved, source), [saved, source]);
  const { height, image } = previewFrame(photo, width, focus);

  useEffect(() => {
    let active = true;
    loadPreviewRaster(uri).then(raster => {
      if (active) setSource(raster);
    }, () => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [uri]);

  useEffect(() => {
    if (!source || !proposedSize) {
      setLayers([]);
      return;
    }
    const frame = requestAnimationFrame(() => {
      try {
        setLayers(patches(composeRaster(source, photo, proposedSize, options)));
        setFailed(false);
      } catch {
        setLayers([]);
        setFailed(true);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [source, proposedSize, photo, options]);

  return (
    <View style={{ width, height, borderRadius: 14, overflow: 'hidden', backgroundColor: colors.inputBg }}>
      <Image source={{ uri }} style={{ position: 'absolute', ...image }} resizeMode="stretch" onError={onError} />
      {source && proposedSize && layers.map((layer, i) => (
        <Image key={i} source={{ uri: layer.uri }} resizeMode="stretch" fadeDuration={0}
          onError={() => setFailed(true)} style={{
            position: 'absolute', left: image.left + image.width * layer.left / source.width,
            top: image.top + image.height * layer.top / source.height,
            width: image.width * layer.width / source.width, height: image.height * layer.height / source.height,
          }} />
      ))}
      {proposedSize && (failed || !layers.length) &&
        <Text style={{ color: colors.text, padding: 8, backgroundColor: colors.bg }}>
          {failed ? 'Couldn’t render this preview. Try a different photo.' : 'Rendering preview…'}
        </Text>}
    </View>
  );
}
