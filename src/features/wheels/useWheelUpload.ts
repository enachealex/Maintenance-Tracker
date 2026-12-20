import { useEffect, useMemo, useRef, useState } from 'react';
import * as ImagePicker from 'expo-image-picker';
import { deleteVehiclePhoto, persistWheelSource, resolvePhotoUri } from '../../core/photoStore';
import type { WheelUpload } from '../../core/types';
import type { Raster } from '../../core/fitment/remap';
import { cutout, locateWheel } from '../../core/fitment/wheelImport';
import { loadPreviewRaster } from './pixels';

const MAX_EDGE = 720;

export function useWheelUpload(upload: WheelUpload | undefined, apply: (value: WheelUpload) => void) {
  const [source, setSource] = useState<{ uri: string; image: Raster | null }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(0);
  const onReady = useRef(apply);
  useEffect(() => { onReady.current = apply; }, [apply]);
  useEffect(() => () => { pending.current++; }, []);

  const uri = upload?.uri;
  useEffect(() => {
    if (!uri || source?.uri === uri) return;
    let active = true;
    resolvePhotoUri(uri).then(url => url ? loadPreviewRaster(url, MAX_EDGE) : null)
      .catch(() => null)
      .then(image => { if (active) setSource({ uri, image }); });
    return () => { active = false; };
  }, [uri, source?.uri]);

  const image = source?.uri === uri ? source?.image : undefined;
  const face = useMemo(() => image && upload ? cutout(image, upload) : undefined, [image, upload]);

  const pick = async () => {
    const request = ++pending.current;
    setError('');
    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
      if (result.canceled || request !== pending.current) return;
      setBusy(true);
      const raster = await loadPreviewRaster(result.assets[0].uri, MAX_EDGE);
      const crop = locateWheel(raster);
      if (!crop) {
        setError('No wheel outline found. Choose a closer photo with a contrasting background.');
        return;
      }
      if (request !== pending.current) return;
      const key = await persistWheelSource(raster);
      if (request !== pending.current) {
        await deleteVehiclePhoto(key);
        return;
      }
      setSource({ uri: key, image: raster });
      onReady.current({ ...crop, uri: key });
    } catch {
      if (request === pending.current) setError('Couldn’t save this wheel. Try a PNG or JPEG and check device storage.');
    } finally {
      if (request === pending.current) setBusy(false);
    }
  };
  return { pick, busy, error, face, image, missing: image === null };
}
