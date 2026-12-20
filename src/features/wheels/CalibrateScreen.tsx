import React, { useEffect, useRef, useState } from 'react';
import * as ImagePicker from 'expo-image-picker';
import { GestureResponderEvent, Image, Platform, Pressable, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { Button, Screen } from '../../components/ui';
import { colors, spacing } from '../../theme';
import { detectWheels, parseTireSize } from '../../core/fitment';
import { placements, rimFraction } from '../../core/fitment/remap';
import { VehiclePhoto } from '../../core/types';
import TireSizeInput from './TireSizeInput';
import { loadPreviewRaster, readImagePixels } from './pixels';
import { isUsableSize } from './logic';
import { adjustGuide, calibrationCrop, checkSavedTread, detectedGuide, dragPatch, Guide, GuideDrag, placement, Point, separated, startDrag, toGuide } from './calibration';

interface PickedPhoto {
  uri: string;
  width: number;
  height: number;
}

export default function CalibrateScreen({ initialFittedSize, existing, onDone, onCancel }: {
  initialFittedSize: string;
  existing?: { photo: VehiclePhoto; url: string };
  onDone: (photo: VehiclePhoto) => Promise<void>;
  onCancel: () => void;
}) {
  const original = existing?.photo;
  const [photo, setPhoto] = useState<PickedPhoto | null>(() => existing ? {
    uri: existing.url, width: existing.photo.calibration.imageWidth, height: existing.photo.calibration.imageHeight,
  } : null);
  const [guides, setGuides] = useState<Guide[]>(() => {
    const fitted = parseTireSize(initialFittedSize);
    return original && fitted && isUsableSize(initialFittedSize)
      ? placements(original.calibration).map((p) => toGuide(p, fitted)) : [];
  });
  const [focus, setFocus] = useState<Guide>();
  const [active, setActive] = useState(0);
  const [fittedSize, setFittedSize] = useState(initialFittedSize);
  const [width, setWidth] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [analysis, setAnalysis] = useState('');
  const [detecting, setDetecting] = useState(false);
  const generation = useRef(0);
  const drag = useRef<GuideDrag | null>(null);
  useEffect(() => () => { generation.current++; }, []);

  useEffect(() => {
    if (!original || !existing || original.calibration.treadChecked) return;
    const fitted = parseTireSize(original.fittedTireSize);
    if (!fitted) return;
    const version = generation.current;
    setDetecting(true);
    loadPreviewRaster(existing.url).then(image => {
      if (version !== generation.current) return;
      const next = checkSavedTread(original, image);
      const guides = placements(next.calibration).map(p => toGuide(p, fitted));
      if (separated(guides)) setGuides(guides);
    }).catch(() => {
      // Keep the original editable guides if the local copy cannot be decoded.
    }).finally(() => {
      if (version === generation.current) setDetecting(false);
    });
  }, [original, existing?.url]);

  const size = parseTireSize(fittedSize);
  const guide = guides[active];
  const crop = calibrationCrop(photo ?? { width: 1, height: 1 }, focus);
  const k = width ? width / crop.width : 1;
  const lip = size ? rimFraction(size) : 0.72;
  const valid = !!photo && !!size && isUsableSize(fittedSize) && guides.length > 0 &&
    guides.every((g) => g.r * width / photo.width >= 6) && !!guide && separated(guides);

  const detect = async (picked: PickedPhoto, version: number) => {
    setDetecting(true);
    setAnalysis('');
    const fallback = 'Couldn’t separate the rim and tire. Check the guides or place them manually.';
    try {
      const px = await readImagePixels(picked.uri, 480, picked);
      if (version !== generation.current) return;
      const hits = px ? detectWheels(px, size && isUsableSize(fittedSize) ? lip : undefined) : [];
      if (!px || !hits.length) {
        setAnalysis(fallback);
        return;
      }
      setGuides(hits.map((hit) => detectedGuide(hit, picked.width / px.width, picked.height / px.height)));
      setActive(0);
      setFocus(undefined);
      setAnalysis(hits.length === 2 ? 'Two wheels detected. Check both rings.' : 'One wheel detected. Check the rings.');
    } catch {
      if (version === generation.current) setAnalysis(fallback);
    } finally {
      if (version === generation.current) setDetecting(false);
    }
  };

  const pick = async (camera: boolean) => {
    setError('');
    try {
      // Keep the browser picker in the original tap event.
      if (camera && Platform.OS !== 'web' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
        setError('Allow camera access or choose an existing photo.');
        return;
      }
      const result = camera
        ? await ImagePicker.launchCameraAsync({ quality: 0.95 })
        : await ImagePicker.launchImageLibraryAsync({ quality: 0.95 });
      if (result.canceled || !result.assets.length) return;
      const asset = result.assets[0];
      const dimensions = asset.width && asset.height ? asset : await Image.getSize(asset.uri);
      const picked = { uri: asset.uri, width: dimensions.width, height: dimensions.height };
      setFocus(undefined);
      setPhoto(picked);
      setGuides([]);
      setActive(0);
      void detect(picked, ++generation.current);
    } catch {
      setError('Could not read the photo. Try another image.');
    }
  };

  // Store all points in image coordinates. A rotation, browser toolbar or
  // keyboard resize only changes the display scale, never the saved measurement.
  const change = (g: Guide, patch: Partial<Guide>, index = active) => {
    if (!photo) return;
    generation.current++;
    setAnalysis('');
    setDetecting(false);
    const next = adjustGuide(g, patch, photo.width, photo.height);
    setGuides((list) => {
      const copy = [...list];
      copy[index] = next;
      return copy;
    });
  };
  const point = (event: GestureResponderEvent): Point | null => {
    const e = event.nativeEvent;
    let x = e.locationX / k, y = e.locationY / k;
    if (Platform.OS === 'web') {
      const frame = (event.currentTarget as unknown as HTMLElement).getBoundingClientRect();
      const touch = e.touches?.[0] ?? e.changedTouches?.[0] ?? e;
      x = (touch.pageX - window.scrollX - frame.left) * crop.width / frame.width;
      y = (touch.pageY - window.scrollY - frame.top) * crop.height / frame.height;
    }
    return Number.isFinite(x + y) ? { x: crop.left + x, y: crop.top + y } : null;
  };
  const begin = (event: GestureResponderEvent) => {
    const p = point(event);
    if (!p) return;
    const gesture = startDrag(guides, active, p);
    drag.current = gesture;
    setActive(gesture.index);
    change(gesture.guide, dragPatch(gesture, p), gesture.index);
  };
  const move = (event: GestureResponderEvent) => {
    const p = point(event);
    const gesture = drag.current;
    if (!p || !gesture) return;
    change(gesture.guide, dragPatch(gesture, p), gesture.index);
  };

  const save = async () => {
    if (!photo || !size || !valid || busy) return;
    setBusy(true);
    setError('');
    try {
      await onDone({
        uri: existing && photo.uri === existing.url ? existing.photo.uri : photo.uri,
        fittedTireSize: fittedSize.trim(), createdAt: new Date().toISOString(),
        calibration: {
          ...placement(guides[0], size), treadChecked: true, imageWidth: photo.width, imageHeight: photo.height,
          ...(guides[1] && { secondWheel: placement(guides[1], size) }),
        },
      });
    } catch {
      setBusy(false);
      setError('Could not save this photo. Free some device storage and retry.');
    }
  };

  return (
    <Screen topPadding={48}>
      <Text style={styles.title}>Align the wheels</Text>
      <Text style={styles.hint}>Use a side view with the whole tire visible. A level photo works best.</Text>
      <View style={styles.row}>
        <Button size="compact" title="Choose photo" onPress={() => pick(false)} disabled={busy} />
        <Button size="compact" title="Camera" variant="ghost" onPress={() => pick(true)} disabled={busy} />
        {photo && <Button size="compact" title={detecting ? 'Scanning…' : 'Auto-detect'} variant="ghost"
          disabled={busy || detecting} onPress={() => detect(photo, ++generation.current)} />}
      </View>
      {photo && <>
        <View style={styles.row}>
          {[0, 1].map((i) => (
            <Button key={i} size="compact" variant={i === active ? 'primary' : 'ghost'}
              title={i === 1 && !guides[i] ? '+ Wheel 2' : 'Wheel ' + (i + 1)}
              disabled={!guides[0]?.r && i === 1} onPress={() => { setFocus(undefined); setActive(i); }} />
          ))}
          {guide && <Pressable accessibilityRole="button" onPress={() => {
            setFocus(undefined);
            generation.current++;
            setDetecting(false);
            setAnalysis('');
            setGuides(guides.filter((_, i) => i !== active));
            setActive(0);
          }}><Text style={{ color: colors.warn }}>Remove</Text></Pressable>}
        </View>
        <Text style={styles.hint}>{detecting ? 'Looking for hubs, rims and tires…' : !guide ? 'Tap the centre of the hub.'
          : !guide.r ? 'Tap the outside edge of the tire.'
          : 'Drag either hub to move it or its outer ring to resize.'}</Text>
        <View testID="calibrate-frame" accessibilityLabel="Tap the hub, then the outer tire edge"
          onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          onStartShouldSetResponder={() => true} onResponderGrant={begin}
          onResponderMove={move} onResponderRelease={() => { drag.current = null; }}
          onResponderTerminate={() => { drag.current = null; }}
          style={[styles.frame, { aspectRatio: crop.width / crop.height },
            Platform.OS === 'web' && { touchAction: 'none' } as ViewStyle]}>
          <Image pointerEvents="none" resizeMode="stretch" style={{
            position: 'absolute', left: percent(-crop.left, crop.width), top: percent(-crop.top, crop.height),
            width: percent(photo.width, crop.width), height: percent(photo.height, crop.height),
          }}
            source={{ uri: photo.uri }} onError={() => setError('Image unavailable. Choose a new photo.')} />
          {guides.map((g, i) => {
            const color = i === active ? '#62F5D1' : '#FFF';
            const cx = g.x - crop.left, cy = g.y - crop.top;
            return <View key={i} pointerEvents="none" style={StyleSheet.absoluteFill}>
              {[1, g.lip ?? lip, ...(g.hub ? [g.hub] : [])].map((part, index) => {
                const ry = g.r * part, rx = ry * g.width;
                return <View key={index} style={{
                  position: 'absolute', left: percent(cx - rx, crop.width), top: percent(cy - ry, crop.height),
                  width: percent(2 * rx, crop.width), height: percent(2 * ry, crop.height),
                  borderRadius: '50%', borderColor: i !== active ? '#FFF' : index === 1 ? '#FFBC55' : index === 2 ? '#FFF' : color,
                  borderWidth: index ? 1 : 2,
                  transform: [{ skewX: `${Math.atan(g.shear ?? 0)}rad` }],
                }} />;
              })}
              <View style={[styles.dot, { backgroundColor: color, left: percent(cx, crop.width), top: percent(cy, crop.height) }]} />
              {i === active && g.r > 0 && <View style={[styles.dot, { backgroundColor: color,
                left: percent(cx + g.r * g.width, crop.width), top: percent(cy, crop.height) }]} />}
            </View>;
          })}
        </View>
        {!!analysis && <Text accessibilityLiveRegion="polite" style={styles.hint}>{analysis}</Text>}
        {guide && <>
          {!!guide.r && <View style={styles.row}>
            <Text style={{ color: '#62F5D1' }}>◯ Tire</Text>
            <Text style={{ color: '#FFBC55' }}>◯ Rim</Text>
            <Text style={{ color: colors.text }}>{guide.hub ? '⊙ Hub cap' : '⊙ Hub center'}</Text>
          </View>}
          <View style={styles.row}>
            {([['←', -1, 0], ['↑', 0, -1], ['↓', 0, 1], ['→', 1, 0]] as const).map(([title, x, y]) =>
              <Button key={title} size="compact" variant="ghost" title={title} onPress={() =>
                change(guide, { x: guide.x + x / k, y: guide.y + y / k })} />)}
            {(!!guide.r || !!focus) && <Button size="compact" variant="ghost"
              title={focus ? 'Full photo' : 'Zoom in'} onPress={() => setFocus(focus ? undefined : guide)} />}
          </View>
          {guide.r > 0 && <>
            <Adjustment name="Outer tire" value={Math.round(guide.r * 2) + ' px'}
              adjust={(d) => change(guide, { r: guide.r + d / k })} />
            <Adjustment name="Metal rim" value={Math.round(2 * guide.r * (guide.lip ?? lip)) + ' px'}
              adjust={(d) => change(guide, { lip: (guide.lip ?? lip) + d * 0.01 })} />
            <Adjustment name="Photo angle" value={Math.round(guide.width * 100) + '%'}
              adjust={(d) => change(guide, { width: guide.width + d * 0.01 })} />
            <Adjustment name="Wheel tilt" value={Math.round(Math.atan(guide.shear ?? 0) * 180 / Math.PI) + '°'}
              adjust={(d) => change(guide, { shear: (guide.shear ?? 0) + d * 0.02 })} />
            <Text style={styles.hint}>Fit the inner ring to the metal lip. Adjust the angle and tilt until both rings follow the wheel.</Text>
          </>}
        </>}
        {guide?.r > 0 && guide.r * width / photo.width < 6 &&
          <Text style={styles.error}>Increase the outer tire size to match the tread or use a closer photo.</Text>}
        {!separated(guides) && <Text style={styles.error}>Move the wheels apart or remove the extra circle.</Text>}
        <TireSizeInput bySize label="Tire size in this photo" value={fittedSize} onChangeText={setFittedSize}
          hint="Use the size printed on the current tire." />
      </>}
      {!!error && <Text style={styles.error}>{error}</Text>}
      <View style={{ gap: 10 }}>
        <Button title={busy ? 'Saving…' : 'Save alignment'} onPress={save} disabled={!valid || busy || detecting} />
        <Button title="Cancel" variant="ghost" onPress={onCancel} disabled={busy} />
      </View>
    </Screen>
  );
}

function percent(value: number, total: number): `${number}%` {
  return `${100 * value / total}%`;
}

function Adjustment({ name, value, adjust }: { name: string; value: string; adjust: (step: number) => void }) {
  return (
    <View style={styles.row}>
      <Text style={{ color: colors.text, flex: 1 }}>{name}</Text>
      <Text style={{ color: colors.textDim }}>{value}</Text>
      {[-1, 1].map((d) => (
        <Pressable key={d} accessibilityRole="button" accessibilityLabel={(d < 0 ? 'Decrease ' : 'Increase ') + name}
          onPress={() => adjust(d)} style={styles.step}>
          <Text style={{ color: colors.text, fontSize: 20 }}>{d < 0 ? '−' : '+'}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  title: { color: colors.text, fontSize: 24, fontWeight: '800', marginBottom: 6 },
  hint: { color: colors.textDim, fontSize: 14, lineHeight: 20, marginBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm, marginBottom: 10 },
  error: { color: colors.danger, marginBottom: 12 },
  frame: { width: '100%', borderRadius: 12, overflow: 'hidden', backgroundColor: colors.inputBg, marginBottom: 10 },
  dot: { position: 'absolute', marginLeft: -6, marginTop: -6, width: 12, height: 12, borderWidth: 2, borderColor: colors.bg, borderRadius: 6 },
  step: { width: 44, height: 42, borderRadius: 10, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center' },
});
