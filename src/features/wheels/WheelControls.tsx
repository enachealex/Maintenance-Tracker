import React, { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button } from '../../components/ui';
import { designs, finishes, inferOutward, validWheel, wheelLabel } from '../../core/fitment/stance';
import { placements } from '../../core/fitment/remap';
import type { VehiclePhoto, WheelDimensions, WheelOptions, WheelUpload } from '../../core/types';
import { colors } from '../../theme';
import type { useWheelUpload } from './useWheelUpload';
import { usePhotoUri } from './usePhotoUri';
import { locateWheel } from '../../core/fitment/wheelImport';
import { Stepper } from './SizeControls';

function WheelFields({ current, title, save, cancel }: {
  current?: WheelDimensions;
  title: string;
  save: (wheel: WheelDimensions) => void;
  cancel?: () => void;
}) {
  const [width, setWidth] = useState(current?.widthIn.toString() ?? '');
  const [offset, setOffset] = useState(current?.offsetMm.toString() ?? '');
  const parse = (s: string) => /^[+-]?\d+([.,]\d{1,2})?$/.test(s.trim()) ? Number(s.replace(',', '.')) : NaN;
  const values = { widthIn: parse(width), offsetMm: parse(offset) };
  const valid = validWheel(values);
  return (
    <View style={s.card}>
      <Text style={s.title}>{title}</Text>
      <Text style={s.hint}>For a marking like 18×8.5J ET35, enter 8.5 and 35. Use the sign button for negative offset.</Text>
      <View style={s.row}>
        <View style={s.flex}>
          <Text style={s.label}>Width (in)</Text>
          <TextInput value={width} onChangeText={setWidth} style={s.input} placeholder="8.5"
            accessibilityLabel="Wheel width in inches" placeholderTextColor={colors.textDim} keyboardType="decimal-pad" />
        </View>
        <View style={s.flex}>
          <Text style={s.label}>Offset (mm)</Text>
          <TextInput value={offset} onChangeText={setOffset} style={s.input} placeholder="+35"
            accessibilityLabel="Wheel offset in millimeters" placeholderTextColor={colors.textDim} keyboardType="decimal-pad" />
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Change offset sign" style={s.sign}
          onPress={() => setOffset(offset.startsWith('-') ? offset.slice(1) : '-' + offset.replace(/^\+/, ''))}>
          <Text style={s.title}>+/−</Text>
        </Pressable>
      </View>
      {!valid && !!width && !!offset && <Text style={s.hint}>Use a width of 3–24 inches and offset from −200 to +200 mm.</Text>}
      <View style={s.row}>
        {cancel && <Button title="Cancel" variant="ghost" size="compact" onPress={cancel} />}
        <View style={s.flex}>
          <Button title={title === 'Fitted wheel' ? 'Save fitted wheel' : 'Apply specs'} size="compact"
            disabled={!valid} onPress={() => { if (valid) save(values); }} />
        </View>
      </View>
    </View>
  );
}

function Choice({ label, selected, onPress, color }: {
  label: string; selected: boolean; onPress: () => void; color?: string;
}) {
  return <Pressable accessibilityRole="button" accessibilityState={{ selected }}
    style={[s.choice, selected && s.active]} onPress={onPress}>
    {!!color && <View style={[s.swatch, { backgroundColor: color }]} />}
    <Text style={[s.choiceText, selected && { color: colors.text }]}>{label}</Text>
  </Pressable>;
}

export default function WheelControls({ photo, options, onPhoto, onChange, upload }: {
  upload: ReturnType<typeof useWheelUpload>;
  photo: VehiclePhoto;
  options?: WheelOptions;
  onPhoto: (photo: VehiclePhoto) => void;
  onChange: (options: WheelOptions) => void;
}) {
  const [adjustCrop, setAdjustCrop] = useState(false);
  const active = options?.upload;
  const url = usePhotoUri(active?.uri);
  const steep = active && upload.image && active.rx * upload.image.width < active.ry * upload.image.height * 0.68;
  const setCrop = (next: WheelUpload) => {
    onChange({ ...options, upload: next });
    if (photo.upload?.uri === next.uri) onPhoto({ ...photo, upload: next });
  };
  const [styling, setStyling] = useState(false);
  const [editing, setEditing] = useState<'fitted' | 'proposed'>();
  const from = photo.fittedWheel;
  const wheel = options?.wheel ?? from;
  const direction = photo.outward ?? inferOutward(photo.calibration);
  const angled = placements(photo.calibration).some(p => (p.widthRatio ?? 1) < 1);
  const apply = (next: WheelDimensions) => {
    onChange({ ...options, wheel: next });
    setEditing(undefined);
  };
  const step = (widthIn: number, offsetMm: number) => {
    const next = { widthIn: Number(widthIn.toFixed(2)), offsetMm: Number(offsetMm.toFixed(2)) };
    return validWheel(next) ? next : null;
  };
  const shades = { silver: '#CDD4DC', graphite: '#666C77', bronze: '#BC8554' };
  return (
    <View style={{ gap: 10 }}>
      <View style={s.card}>
        <View style={s.row}>
          <View style={s.flex}>
            <Text style={s.title}>{active ? 'Your wheel' : 'Try a real wheel'}</Text>
            <Text style={s.hint}>Choose one rim on a plain or transparent background. A front view works best.</Text>
          </View>
          <Button size="compact" title={upload.busy ? 'Cutting out…' : photo.upload || active ? 'Replace wheel' : 'Upload wheel'}
            disabled={upload.busy} onPress={upload.pick} />
        </View>
        {!!steep && <Text style={{ color: colors.warn, fontSize: 13 }}>
          This angle hides some spokes. Check the hub in Adjust cutout or choose a straighter photo.
        </Text>}
        {!!upload.error && <Text style={s.hint} accessibilityLiveRegion="polite">{upload.error}</Text>}
        {(photo.upload || active) && <View style={s.wrap}>
          {active && <Choice label="Use original" selected={false}
            onPress={() => onChange({ wheel: options?.wheel })} />}
          {photo.upload && active?.uri !== photo.upload.uri && <Choice label="Use upload" selected={false}
            onPress={() => onChange({ wheel: options?.wheel, upload: photo.upload })} />}
          {active && upload.image && <Choice label="Adjust cutout" selected={adjustCrop}
            onPress={() => setAdjustCrop(!adjustCrop)} />}
          {photo.upload && (!active || active.uri === photo.upload.uri) && <Choice label="Remove upload" selected={false}
            onPress={() => {
              if (active) onChange({ wheel: options?.wheel });
              onPhoto({ ...photo, upload: undefined });
              setAdjustCrop(false);
            }} />}
        </View>}
        {adjustCrop && active && url && upload.image && <>
          <Text style={s.hint}>Line up the gold ring with the metal lip and the dot with the hub.</Text>
          <View style={{ alignSelf: 'center', width: '100%', maxWidth: Math.min(230, 220 * upload.image.width / upload.image.height),
            aspectRatio: upload.image.width / upload.image.height, overflow: 'hidden' }}>
            <Image style={StyleSheet.absoluteFill} resizeMode="stretch" source={{ uri: url }} />
            <View style={{ position: 'absolute', borderRadius: '50%', borderWidth: 2, borderColor: '#FFBC55',
              left: `${100 * (active.x - active.rx)}%`, top: `${100 * (active.y - active.ry)}%`,
              width: `${200 * active.rx}%`, height: `${200 * active.ry}%`, transform: [{ rotate: `${active.angle ?? 0}rad` }] }}>
              <View style={{ position: 'absolute', top: '50%', left: `${50 + 50 * (active.shift ?? 0)}%`,
                width: 10, height: 10, marginLeft: -5, marginTop: -5, borderRadius: 5,
                borderColor: '#000', borderWidth: 1, backgroundColor: '#FFBC55' }} />
            </View>
          </View>
          <View style={s.row}>
            {([['←', -1, 0], ['↑', 0, -1], ['↓', 0, 1], ['→', 1, 0]] as const).map(([label, dx, dy]) =>
              <Choice key={label} label={label} selected={false} onPress={() => setCrop({ ...active,
                x: Math.max(0, Math.min(1, active.x + dx * active.rx * 0.035)),
                y: Math.max(0, Math.min(1, active.y + dy * active.ry * 0.035)) })} />)}
          </View>
          <View style={s.row}>
            {(['rx', 'ry'] as const).map(axis => <Stepper key={axis} label={axis === 'rx' ? 'Crop width' : 'Crop height'}
              color="#FFBC55" value={Math.round(active[axis] * 200) + '%'}
              next={step => {
                const value = active[axis] * (step > 0 ? 1.035 : 1 / 1.035);
                return value < 0.02 || value > 0.7 ? null : { ...active, [axis]: value };
              }} onChange={setCrop} />)}
          </View>
          <View style={s.row}>
            <Stepper label="Hub position" color="#FFBC55" value={Math.round((active.shift ?? 0) * 100) + '%'}
              next={step => {
                const shift = Number(((active.shift ?? 0) + step * 0.02).toFixed(2));
                return Math.abs(shift) > 0.45 ? null : { ...active, shift };
              }} onChange={setCrop} />
            <Stepper label="Crop angle" color="#FFBC55" value={Math.round((active.angle ?? 0) * 180 / Math.PI) + '°'}
              next={step => {
                const angle = (active.angle ?? 0) + step * Math.PI / 90;
                return Math.abs(angle) > Math.PI ? null : { ...active, angle };
              }} onChange={setCrop} />
          </View>
          <View style={s.wrap}>
            <Choice label={active.cleanup ? 'Clear gaps ✓' : 'Clear gaps'} selected={active.cleanup}
              onPress={() => setCrop({ ...active, cleanup: !active.cleanup })} />
            <Choice label="Auto crop" selected={false} onPress={() => {
              const crop = locateWheel(upload.image!);
              if (crop) setCrop({ uri: active.uri, ...crop });
            }} />
          </View>
        </>}
      </View>
      <View style={s.row}>
        <Choice label="Width & offset" selected={!styling} onPress={() => setStyling(false)} />
        <Choice label="Design & finish" selected={styling} onPress={() => setStyling(true)} />
      </View>
      {!styling && (!from || editing === 'fitted' ? (
        <WheelFields key="fitted" title="Fitted wheel" current={from}
          cancel={from ? () => setEditing(undefined) : undefined}
          save={fittedWheel => { onPhoto({ ...photo, fittedWheel }); setEditing(undefined); }} />
      ) : wheel && <>
        <View style={s.row}>
          <Text style={[s.label, s.flex]}>Fitted · {wheelLabel(from)}</Text>
          <Pressable accessibilityRole="button" style={s.link} onPress={() => setEditing('fitted')}>
            <Text style={s.label}>Edit fitted</Text>
          </Pressable>
        </View>
        {editing === 'proposed' ? (
          <WheelFields key="proposed" title="Proposed wheel" current={wheel} save={apply} cancel={() => setEditing(undefined)} />
        ) : <>
          <View style={s.row}>
            <Stepper label="Wheel width" color="#FFBC55" value={wheel.widthIn + '"'}
              next={n => step(wheel.widthIn + n * 0.5, wheel.offsetMm)} onChange={apply} />
            <Stepper label="Offset (mm)" color="#FFBC55" value={(wheel.offsetMm > 0 ? '+' : '') + wheel.offsetMm}
              next={n => step(wheel.widthIn, wheel.offsetMm + n * 5)} onChange={apply} />
          </View>
          <View style={s.row}>
            <Text style={[s.hint, s.flex]}>Lower ET moves the wheel out.</Text>
            <Pressable accessibilityRole="button" style={s.link} onPress={() => setEditing('proposed')}>
              <Text style={s.label}>Type values</Text>
            </Pressable>
          </View>
        </>}
        {angled ? <>
          <View style={s.row}>
            <Text style={[s.label, s.flex]}>Outward in photo</Text>
            <Choice label="← Left" selected={direction === -1} onPress={() => onPhoto({ ...photo, outward: -1 })} />
            <Choice label="Right →" selected={direction === 1} onPress={() => onPhoto({ ...photo, outward: 1 })} />
          </View>
          <Text style={s.hint}>Check the suggested direction. Flip it if the wheel moves the wrong way.</Text>
        </> : <Text style={s.hint}>A straight side view hides offset changes. Use an angled photo and check the rings in Align.</Text>}
      </>)}
      {styling && <>
        <Text style={s.title}>Wheel design</Text>
        <View style={s.wrap}>
          <Choice label="Photo" selected={!options?.design && !active}
            onPress={() => onChange({ ...options, design: undefined, upload: undefined })} />
          {(Object.keys(designs) as (keyof typeof designs)[]).map(design =>
            <Choice key={design} label={designs[design]} selected={options?.design === design}
              onPress={() => onChange({ ...options, design, upload: undefined })} />)}
        </View>
        <Text style={s.title}>Finish</Text>
        <View style={s.wrap}>
          <Choice label="As shown" selected={!options?.finish} onPress={() => onChange({ ...options, finish: undefined })} />
          {(Object.keys(finishes) as (keyof typeof finishes)[]).map(finish =>
            <Choice key={finish} label={finishes[finish]} color={shades[finish]} selected={options?.finish === finish}
              onPress={() => onChange({ ...options, finish })} />)}
        </View>
        <Text style={s.hint}>Designs are illustrative. Use Adjust to change wheel diameter.</Text>
      </>}
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 },
  flex: { flex: 1 },
  title: { color: colors.text, fontWeight: '700', fontSize: 16 },
  label: { color: colors.text, fontWeight: '600', fontSize: 14 },
  hint: { color: colors.textDim, lineHeight: 18, fontSize: 13 },
  card: { backgroundColor: colors.card, gap: 10, padding: 12, borderRadius: 12 },
  choice: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4,
    borderRadius: 10, minHeight: 43, flexGrow: 1, paddingHorizontal: 7,
    borderColor: colors.cardBorder, borderWidth: 1, backgroundColor: colors.card },
  choiceText: { color: colors.textDim, fontWeight: '600', fontSize: 13 },
  active: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
  swatch: { width: 13, height: 13, borderRadius: 7, borderColor: colors.textDim, borderWidth: 1 },
  sign: { minWidth: 45, height: 46, alignSelf: 'flex-end', alignItems: 'center', justifyContent: 'center',
    borderRadius: 10, backgroundColor: colors.accentSoft },
  link: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 8, borderRadius: 9, backgroundColor: colors.accentSoft },
  input: { minHeight: 46, marginTop: 4, color: colors.text, fontSize: 16, backgroundColor: colors.inputBg,
    borderColor: colors.cardBorder, borderWidth: 1, paddingHorizontal: 10, borderRadius: 10 },
});
