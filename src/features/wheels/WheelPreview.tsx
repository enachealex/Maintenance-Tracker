import React from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { colors } from '../../theme';
import { parseTireSize } from '../../core/fitment';
import { placements, wheelMapping } from '../../core/fitment/remap';
import { VehiclePhoto } from '../../core/types';

/** Native fallback uses image clips. Mobile browsers resolve WheelPreview.web.tsx. */
export default function WheelPreview({ photo, proposedSize, width, uri, onError }: {
  photo: VehiclePhoto;
  proposedSize: string | null;
  width: number;
  uri: string;
  focus?: number;
  onError: () => void;
}) {
  const fitted = parseTireSize(photo.fittedTireSize);
  const proposed = proposedSize && parseTireSize(proposedSize);
  const cal = photo.calibration;
  const k = width / cal.imageWidth;
  const height = cal.imageHeight * k;

  return (
    <View style={[styles.frame, { width, height }]}>
      <Image source={{ uri }} style={{ width, height }} resizeMode="stretch" onError={onError} />
      {fitted && proposed && placements(cal).map((p, i) => {
        const m = wheelMapping(p, fitted, proposed, k);
        if (m.radius === m.target && m.rim === m.targetRim && !m.widthShift) return null;
        const tilt = Math.atan(m.shear);
        const disc = (r: number, aspect = m.aspect) => ({
          left: m.x - r, top: m.y - r, width: 2 * r, height: 2 * r,
          borderRadius: r, transform: [{ skewX: `${tilt}rad` }, { scaleX: aspect }],
        });
        // Cancel the original projection inside the clip. The tire layer
        // retains the extra horizontal stretch while the wheel face does not.
        const layer = (r: number, zoom: number, aspect = m.aspect) => (
          <View style={[styles.circle, disc(r, aspect)]}>
            <View style={{ width: r * 2, height: r * 2, transform: [{ scaleX: 1 / m.aspect }, { skewX: `${-tilt}rad` }] }}>
              <Image source={{ uri }} resizeMode="stretch" style={{
                position: 'absolute', width: width * zoom, height: height * zoom,
                left: r - m.x * zoom, top: r - m.y * zoom,
              }} />
            </View>
          </View>
        );
        const rubberScale = m.target / m.radius;
        const rubberAspect = m.aspect + m.widthShift / m.target;
        return (
          <React.Fragment key={i}>
            {(m.target < m.radius || m.target * rubberAspect < m.radius * m.aspect) && <View style={[styles.circle, disc(m.radius), { backgroundColor: '#111318' }]} />}
            {layer(m.target, rubberScale, rubberAspect)}
            {(m.rim * rubberScale > m.targetRim || m.rim * rubberScale * rubberAspect > m.targetRim * m.aspect) &&
              <View style={[styles.circle, disc(m.rim * rubberScale, rubberAspect), { backgroundColor: '#191B20' }]} />}
            {layer(m.targetRim, m.targetRim / m.rim)}
          </React.Fragment>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { borderRadius: 14, overflow: 'hidden', backgroundColor: colors.inputBg, alignSelf: 'center' },
  circle: { position: 'absolute', overflow: 'hidden' },
});
