import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { geometryOf, parseTireSize, TireSize } from '../../core/fitment';
import { colors, spacing } from '../../theme';
import { isUsableSize, resizeTire, resizeWheel, resizeWidth } from './logic';
import SizePickers from './SizePickers';
import TireSizeInput from './TireSizeInput';

type Mode = 'Wheels' | 'Adjust' | 'Dials' | 'Type size';

export default function SizeControls({ fitted, proposed, onChange, wheels, onReset }: {
  wheels: React.ReactNode;
  onReset: () => void;
  fitted: TireSize;
  proposed: string;
  onChange: (size: string) => void;
}) {
  const [mode, setMode] = useState<Mode>('Adjust');
  const [auto, setAuto] = useState(true);
  const valid = isUsableSize(proposed);
  const current = valid ? parseTireSize(proposed)! : fitted;
  const geometry = geometryOf(current);
  const modes: Mode[] = current.kind === 'metric' ? ['Adjust', 'Wheels', 'Dials', 'Type size'] : ['Adjust', 'Wheels', 'Type size'];
  const selected = modes.includes(mode) ? mode : 'Adjust';
  const wheel = (rim: number) => resizeWheel(current, rim, auto);

  return (
    <View style={styles.container}>
      <View style={styles.row}>
        {modes.map((label) => (
          <Pressable key={label} accessibilityRole="button" accessibilityState={{ selected: selected === label }}
            style={styles.tab} onPress={() => {
              if (label !== 'Type size' && !valid) onChange('');
              setMode(label);
            }}>
            <Text style={[styles.label, selected === label && styles.active]}>{label}</Text>
          </Pressable>
        ))}
        <Pressable accessibilityRole="button" style={styles.tab} onPress={onReset}>
          <Text style={styles.label}>Reset</Text>
        </Pressable>
      </View>
      {selected === 'Wheels' ? wheels : selected === 'Type size' ? (
        <TireSizeInput label="Proposed tire size" value={proposed} onChangeText={onChange} />
      ) : <>
        {selected === 'Dials' ? (
          <SizePickers value={proposed} base={fitted.raw} onChange={onChange} onWheelChange={(rim) => {
            const next = wheel(rim);
            if (next) onChange(next);
          }} />
        ) : (
          <View style={{ gap: 6 }}>
            <View style={styles.row}>
              <Stepper label="Wheel" value={current.rimDiameterIn + '"'} color="#FFBC55"
                next={(step) => wheel(current.rimDiameterIn + step)} onChange={onChange} />
              <Stepper label="Tire height" value={geometry.overallDiameterIn.toFixed(1) + '"'} color="#62F5D1"
                next={(step) => resizeTire(current, step)} onChange={onChange} />
            </View>
            <Stepper label="Tire width" color="#62F5D1" horizontal
              value={current.kind === 'metric' ? current.sectionWidthMm + ' mm' : (current.sectionWidthMm / 25.4).toFixed(2) + '"'}
              next={(step) => resizeWidth(current, step)} onChange={onChange} />
          </View>
        )}
        <Pressable accessibilityRole="switch" accessibilityLabel="Auto sidewall" accessibilityState={{ checked: auto }}
          style={styles.link} onPress={() => setAuto(!auto)}>
          <View style={[styles.track, auto && { backgroundColor: colors.accent, alignItems: 'flex-end' }]}>
            <View style={styles.thumb} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.setting}>Auto sidewall · {Math.round(geometry.sidewallMm)} mm</Text>
            <Text style={styles.hint}>{auto ? 'Wheel changes aim to keep tire height close.'
              : 'Tire height changes with the wheel.'}</Text>
          </View>
        </Pressable>
      </>}
    </View>
  );
}

export function Stepper<T>({ label, color, value, next, onChange, horizontal }: {
  horizontal?: boolean;
  label: string; color: string; value: string;
  next: (step: -1 | 1) => T | null;
  onChange: (size: T) => void;
}) {
  function control(step: -1 | 1) {
    const size = next(step);
    return <Pressable accessibilityRole="button" disabled={!size} accessibilityState={{ disabled: !size }}
      accessibilityLabel={(step < 0 ? 'Decrease ' : 'Increase ') + label.toLowerCase()}
      onPress={() => { if (size) onChange(size); }}
      style={({ pressed }) => [styles.button, { opacity: !size ? 0.25 : pressed ? 0.6 : 1 }]}>
      <Text style={{ fontSize: 24, color }}>{step < 0 ? '−' : '+'}</Text>
    </Pressable>;
  }
  return (
    <View style={[styles.card, horizontal ? styles.wide : styles.half]}>
      <Text style={[styles.setting, { textAlign: 'center', color }]}>{label}</Text>
      <View style={styles.row}>
        {control(-1)}
        <Text adjustsFontSizeToFit numberOfLines={1} style={styles.value}>{value}</Text>
        {control(1)}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { marginBottom: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 4 },
  tab: { minHeight: 42, justifyContent: 'center', paddingHorizontal: 2 },
  label: { fontSize: 13, color: colors.textDim },
  active: { color: colors.text, fontWeight: '800' },
  card: { backgroundColor: colors.card, paddingTop: 9, paddingHorizontal: 2, borderRadius: 12 },
  half: { flex: 1 },
  wide: { minHeight: 46, paddingTop: 0, paddingLeft: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  button: { width: 42, height: 46, justifyContent: 'center', alignItems: 'center' },
  value: { flexShrink: 1, color: colors.text, fontSize: 17, fontWeight: '800' },
  setting: { color: colors.text, fontSize: 14, fontWeight: '700' },
  hint: { color: colors.textDim, fontSize: 13, marginTop: 3 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12 },
  track: { backgroundColor: colors.cardBorder, width: 40, borderRadius: 14, padding: 3 },
  thumb: { backgroundColor: '#FFF', width: 18, height: 18, borderRadius: 9 },
});
