import { useCallback, useEffect, useRef, useState } from 'react';
import { loadData, saveData } from './storage';
import { AppData } from './types';
import { deleteVehiclePhoto } from './photoStore';

function photoUris(data: AppData | null) {
  const uris = new Set<string>();
  for (const { wheels } of data?.vehicles ?? []) {
    if (wheels?.photo) uris.add(wheels.photo.uri);
    if (wheels?.photo?.upload) uris.add(wheels.photo.upload.uri);
    for (const { options } of wheels?.builds ?? []) {
      if (options?.upload) uris.add(options.upload.uri);
    }
  }
  return uris;
}

/** Keep the latest edit in memory. Only publish reminders or retire old photos after a durable save. */
export function useGarage() {
  const [data, setData] = useState<AppData | null>(null);
  const [saved, setSaved] = useState<AppData | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [unsaved, setUnsaved] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const dataRef = useRef<AppData | null>(null);
  const persisted = useRef<AppData | null>(null);
  const writes = useRef(Promise.resolve());

  const commit = useCallback((next: AppData) => {
    dataRef.current = next;
    setData(next);
    setLoadError(false);
    writes.current = writes.current.then(async () => {
      try {
        await saveData(next);
      } catch {
        if (dataRef.current === next) setUnsaved(true);
        return;
      }
      const previous = persisted.current;
      persisted.current = next;
      const keep = photoUris(next);
      for (const uri of photoUris(previous)) {
        if (!keep.has(uri) && !photoUris(dataRef.current).has(uri)) {
          void deleteVehiclePhoto(uri).catch(() => {});
        }
      }
      if (dataRef.current === next) {
        setUnsaved(false);
        setSaved(next);
      }
    });
  }, []);

  useEffect(() => {
    let active = true;
    setLoadError(false);
    loadData().then((garage) => {
      if (!active) return;
      persisted.current = garage;
      // Only a successful read can enter the migration/write path.
      commit(garage);
    }, () => {
      if (active) setLoadError(true);
    });
    return () => { active = false; };
  }, [attempt, commit]);

  const retry = () => {
    if (dataRef.current) commit(dataRef.current);
    else setAttempt((n) => n + 1);
  };
  return { data, dataRef, saved, commit, loadError, unsaved, retry };
}
