import { useEffect, useState } from 'react';
import { resolvePhotoUri } from '../../core/photoStore';

// undefined = loading, null = missing. Never reuse a previous vehicle's URL.
export function usePhotoUri(uri?: string): string | null | undefined {
  const [result, setResult] = useState<{ key: string; value: string | null }>();
  useEffect(() => {
    if (!uri) return;
    let active = true;
    resolvePhotoUri(uri).then((value) => {
      if (active) setResult({ key: uri, value });
    });
    return () => { active = false; };
  }, [uri]);
  return uri && result?.key === uri ? result.value : undefined;
}
