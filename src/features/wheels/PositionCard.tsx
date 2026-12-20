import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Card } from '../../components/ui';
import { colors } from '../../theme';
import type { VehiclePhoto, WheelDimensions, WheelOptions } from '../../core/types';
import { offsetToBackspacing, TireSize } from '../../core/fitment';
import { edgeChanges, projection } from '../../core/fitment/stance';
import { placements, wheelMapping } from '../../core/fitment/remap';

export function movement(mm: number, inner = false) {
  const amount = Number(Math.abs(mm).toFixed(1));
  if (!amount) return 'Unchanged';
  const direction = inner ? (mm > 0 ? 'less room' : 'more room') : (mm > 0 ? 'out' : 'in');
  return `${amount} mm ${direction}`;
}

export default function PositionCard({ photo, fitted, proposed, options }: {
  photo: VehiclePhoto; fitted: TireSize; proposed: TireSize; options?: WheelOptions;
}) {
  const from = photo.fittedWheel;
  if (!from) return null;
  const to = options?.wheel ?? from;
  const setup = projection(photo, options);
  const { spread, stance, tireOuter, tireInner } = edgeChanges(fitted, proposed, setup);
  if (!stance) return null;
  const nextWidth = proposed.sectionWidthMm + spread;
  const limited = placements(photo.calibration).some(p => wheelMapping(p, fitted, proposed, 1, setup).limited);
  // Same datum and scale for both rows. Positive ET places the centerline inboard.
  const range = Math.max(Math.abs(from.offsetMm) + Math.max(from.widthIn * 25.4, fitted.sectionWidthMm) / 2,
    Math.abs(to.offsetMm) + Math.max(to.widthIn * 25.4, nextWidth) / 2) * 2.15;
  const bar = (width: number, offset: number) => ({
    left: `${50 - (offset + width / 2) / range * 100}%` as const,
    width: `${width / range * 100}%` as const,
  });
  const diagram = (label: string, w: WheelDimensions, section: number) => (
    <View style={s.row}>
      <Text style={s.caption}>{label}</Text>
      <View style={s.track}>
        <View style={[s.tire, bar(section, w.offsetMm)]} />
        <View style={[s.rim, bar(w.widthIn * 25.4, w.offsetMm)]} />
        <View style={s.hub} />
      </View>
    </View>
  );
  return (
    <Card style={s.card}>
      <Text style={s.title}>Position vs fitted wheels</Text>
      <View style={s.row}>
        <Text style={s.caption} />
        <View style={s.axis}>
          <Text style={s.dim}>Inner</Text>
          <Text style={[s.dim, s.mid]}>Hub</Text>
          <Text style={s.dim}>Outer</Text>
        </View>
      </View>
      {diagram('Fitted', from, fitted.sectionWidthMm)}
      {diagram('Preview', to, nextWidth)}
      <View style={s.row}>
        <Text style={s.caption} />
        <Text style={s.column}>Inner clearance</Text><Text style={s.column}>Outer edge</Text>
      </View>
      <View style={s.row}>
        <Text style={[s.caption, { color: '#62F5D1' }]}>Tire</Text>
        <Text style={s.column}>{movement(tireInner, true)}</Text><Text style={s.column}>{movement(tireOuter)}</Text>
      </View>
      <View style={s.row}>
        <Text style={[s.caption, { color: '#FFBC55' }]}>Rim</Text>
        <Text style={s.column}>{movement(stance.innerClearanceDeltaMm, true)}</Text>
        <Text style={s.column}>{movement(stance.pokeDeltaMm)}</Text>
      </View>
      <Text style={s.dim}>Approx. backspacing {offsetToBackspacing(from.widthIn, from.offsetMm).toFixed(2)}″ → {offsetToBackspacing(to.widthIn, to.offsetMm).toFixed(2)}″</Text>
      <Text style={s.dim}>{spread
        ? 'Tire estimate includes about 0.2″ of section width per 0.5″ change in rim width.'
        : 'Tire position uses nominal section widths.'} Actual fender and suspension gaps require measurements.</Text>
      {limited && <Text style={s.notice}>The photo limits extreme movement to keep the rim inside the tire. Use the numbers above.</Text>}
    </Card>
  );
}

const s = StyleSheet.create({
  card: { gap: 8, marginBottom: 14 },
  title: { fontSize: 16, fontWeight: '700', color: colors.text },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  caption: { color: colors.text, width: 60, fontSize: 13, fontWeight: '600' },
  column: { flex: 1, color: colors.text, fontSize: 13, textAlign: 'right' },
  dim: { fontSize: 12, color: colors.textDim, lineHeight: 17 },
  notice: { color: colors.warn, fontSize: 12, lineHeight: 17 },
  axis: { flex: 1, flexDirection: 'row', justifyContent: 'space-between' },
  mid: { position: 'absolute', width: '100%', textAlign: 'center' },
  track: { height: 22, flex: 1, backgroundColor: colors.inputBg, borderRadius: 5 },
  tire: { position: 'absolute', top: 2, bottom: 2, backgroundColor: '#286759', borderRadius: 8, borderColor: '#62F5D1', borderWidth: 1 },
  rim: { position: 'absolute', top: 8, height: 6, backgroundColor: '#FFBC55', borderRadius: 1 },
  hub: { position: 'absolute', left: '50%', top: -2, bottom: -2, width: 2, backgroundColor: colors.text },
});
