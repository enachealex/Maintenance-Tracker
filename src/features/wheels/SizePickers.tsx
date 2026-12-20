import React, { useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { colors } from '../../theme';
import { geometryOf, TireSize } from '../../core/fitment';
import { isUsableSize } from './logic';

const range = (first: number, last: number, step: number) =>
  Array.from({ length: Math.round((last - first) / step) + 1 }, (_, i) => first + i * step);

const widths = range(105, 405, 10);
const ratios = range(20, 85, 5);
const rims = [...range(10, 36, 1), 16.5, 17.5, 19.5, 22.5, 24.5].sort((a, b) => a - b);
const heights = range(24, 54, 1);
const inchWidths = range(5, 24, 0.5);

function Choice({ label, value, values, onPick }: {
  label: string; value: number | undefined; values: number[]; onPick: (v: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const format = (n: number) => values === inchWidths ? n.toFixed(2) : String(n);
  const options = value !== undefined && !values.includes(value)
    ? [...values, value].sort((a, b) => a - b) : values;
  return <View style={s.field}>
    <Text style={s.label}>{label}</Text>
    {Platform.OS === 'web' ? (
      <select aria-label={label} value={value ?? ''} onChange={e => onPick(Number(e.target.value))}
        style={{ width: '100%', minWidth: 0, colorScheme: 'dark', background: colors.inputBg,
          color: colors.text, border: '1px solid ' + colors.cardBorder, padding: '0 6px',
          height: 46, borderRadius: 9, fontSize: 16, fontWeight: 600 }}>
        {value === undefined && <option value="" disabled>Select</option>}
        {options.map(n => <option key={n} value={n}>{format(n)}</option>)}
      </select>
    ) : <>
      <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityValue={{ text: String(value ?? 'Select') }}
        onPress={() => setOpen(true)} style={s.control}>
        <Text style={s.value}>{value === undefined ? 'Select' : format(value)}</Text><Text style={s.label}>▾</Text>
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={s.overlay}>
          <Pressable style={StyleSheet.absoluteFill} accessibilityRole="button" accessibilityLabel="Close choices"
            onPress={() => setOpen(false)} />
          <View style={s.sheet}>
            <View style={s.heading}>
              <Text style={s.value}>{label}</Text>
              <Pressable accessibilityRole="button" onPress={() => setOpen(false)} hitSlop={10}>
                <Text style={s.label}>Cancel</Text>
              </Pressable>
            </View>
            <ScrollView contentOffset={{ x: 0, y: Math.max(0, options.indexOf(value ?? 0) - 2) * 48 }}>
              {options.map(n => <Pressable key={n} accessibilityRole="button" accessibilityState={{ selected: n === value }}
                style={[s.option, n === value && { backgroundColor: colors.accentSoft }]}
                onPress={() => { onPick(n); setOpen(false); }}>
                <Text style={s.value}>{format(n)}</Text>
                {n === value && <Text style={{ color: colors.accent }}>✓</Text>}
              </Pressable>)}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>}
  </View>;
}

type Parts = (number | undefined)[];

/** Manual selections are exact. Automatic sidewall sizing belongs to Adjust. */
export default function SizePickers({ current, onChange }: {
  current?: TireSize | null; onChange: (size: string) => void;
}) {
  const [draft, setDraft] = useState<{ inches: boolean; parts: Parts }>();
  // Changing the fitted size or tapping a suggested size cancels a partial selection.
  React.useEffect(() => { setDraft(undefined); }, [current?.raw]);
  const inches = draft?.inches ?? (current?.kind === 'flotation');
  const parts = draft?.parts ?? (current ? [
    inches ? Number(geometryOf(current).overallDiameterIn.toFixed(2)) : current.sectionWidthMm,
    inches ? Number((current.sectionWidthMm / 25.4).toFixed(2)) : current.aspectRatio,
    current.rimDiameterIn,
  ] : [undefined, undefined, undefined]);
  const pick = (i: number, n: number) => {
    const next = parts.slice();
    next[i] = n;
    const [a, b, rim] = next;
    if (a && b && rim) {
      const size = inches ? `${a}x${b.toFixed(2)}R${rim}` : `${a}/${b}R${rim}`;
      if (isUsableSize(size)) {
        setDraft(undefined);
        onChange(size);
        return;
      }
    }
    setDraft({ inches, parts: next });
  };
  return <View style={{ gap: 7 }}>
    <View style={s.row}>
      {['Metric', 'Inches'].map((text, i) =>
        <Pressable key={text} accessibilityRole="button" accessibilityState={{ selected: inches === !!i }}
          style={[s.mode, inches === !!i && { backgroundColor: colors.accentSoft }]}
          onPress={() => {
            if (inches === !!i) return;
            if (current && (current.kind === 'flotation') === !!i) setDraft(undefined);
            else setDraft({ inches: !!i, parts: [undefined, undefined, parts[2]] });
          }}>
          <Text style={{ color: inches === !!i ? colors.text : colors.textDim, fontWeight: '600' }}>{text}</Text>
        </Pressable>)}
    </View>
    <View style={s.row}>
      <Choice label={inches ? 'Height (in)' : 'Width (mm)'} value={parts[0]} values={inches ? heights : widths}
        onPick={n => pick(0, n)} />
      <Choice label={inches ? 'Width (in)' : 'Aspect ratio'} value={parts[1]} values={inches ? inchWidths : ratios}
        onPick={n => pick(1, n)} />
      <Choice label="Rim diameter" value={parts[2]}
        values={inches && parts[0] ? rims.filter(n => n < parts[0]! - 36 / 25.4) : rims} onPick={n => pick(2, n)} />
    </View>
    {draft && <Text style={s.label}>{parts.every(Boolean) ? 'Choose a smaller rim or taller tire.' :
      'Choose all three values to apply this size.'}</Text>}
  </View>;
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', gap: 6 },
  mode: { borderRadius: 8, paddingHorizontal: 14, minHeight: 38, justifyContent: 'center' },
  field: { flex: 1, minWidth: 0, gap: 5, justifyContent: 'flex-end' },
  control: { borderRadius: 9, backgroundColor: colors.inputBg, borderWidth: 1, borderColor: colors.cardBorder,
    minHeight: 46, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 10 },
  value: { color: colors.text, fontWeight: '700', fontSize: 16 },
  label: { color: colors.textDim, fontSize: 13 },
  overlay: { flex: 1, backgroundColor: '#0009', justifyContent: 'flex-end' },
  sheet: { maxHeight: '65%', backgroundColor: colors.card, borderTopLeftRadius: 18, borderTopRightRadius: 18, paddingBottom: 34 },
  heading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 18 },
  option: { height: 48, paddingHorizontal: 22, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
