import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button } from '../../components/ui';
import { designs, finishes, inferOutward, validWheel, wheelLabel } from '../../core/fitment/stance';
import { placements } from '../../core/fitment/remap';
import type { VehiclePhoto, WheelDimensions, WheelOptions } from '../../core/types';
import { colors } from '../../theme';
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

export default function WheelControls({ photo, options, onPhoto, onChange }: {
  photo: VehiclePhoto;
  options?: WheelOptions;
  onPhoto: (photo: VehiclePhoto) => void;
  onChange: (options: WheelOptions) => void;
}) {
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
          <Choice label="Photo" selected={!options?.design} onPress={() => onChange({ ...options, design: undefined })} />
          {(Object.keys(designs) as (keyof typeof designs)[]).map(design =>
            <Choice key={design} label={designs[design]} selected={options?.design === design}
              onPress={() => onChange({ ...options, design })} />)}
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
