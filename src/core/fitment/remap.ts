import { WheelCalibration, WheelPlacement } from '../types';
import { geometryOf } from './geometry';
import { RIM_FLANGE_ALLOWANCE_IN } from './render';
import { TireSize } from './types';
import { edgeChanges, Projection } from './stance';
import { paintFace } from './wheelFace';

export function placements(c: WheelCalibration): WheelPlacement[] {
  return c.secondWheel ? [c, c.secondWheel] : [c];
}

export function rimFraction(size: TireSize) {
  return Math.min(0.96, (size.rimDiameterIn + RIM_FLANGE_ALLOWANCE_IN) / geometryOf(size).overallDiameterIn);
}

/** All radii and centre coordinates are expressed in output pixels. */
export function wheelMapping(p: WheelPlacement, fitted: TireSize, proposed: TireSize, scale: number, options: Projection = {}) {
  const radius = p.pixelsPerInch * scale * geometryOf(fitted).overallDiameterIn / 2;
  const target = p.pixelsPerInch * scale * geometryOf(proposed).overallDiameterIn / 2;
  const rim = radius * (p.lipRatio ?? rimFraction(fitted));
  const targetRim = Math.min(target * 0.98, rim *
    (proposed.rimDiameterIn + RIM_FLANGE_ALLOWANCE_IN) / (fitted.rimDiameterIn + RIM_FLANGE_ALLOWANCE_IN));
  // Project the CHANGE from the photograph. A face-on rim has no visible
  // axle length. The projected scale is different for each wheel in a pair.
  const aspect = p.widthRatio ?? 1;
  const change = edgeChanges(fitted, proposed, options);
  const pxPerMm = p.pixelsPerInch * scale / 25.4 * Math.sqrt(Math.max(0, 1 - aspect * aspect));
  const direction = options.outward ?? 1;
  const projected = (change.tireOuter - change.center) * pxPerMm;
  const rubber = (target - targetRim) * aspect;
  const widthShift = Math.max(-0.8 * rubber, Math.min(projected, target * aspect));
  const tireOffset = change.center * direction * pxPerMm;
  const lipTravel = ((change.stance?.pokeDeltaMm ?? 0) - change.center) * direction * pxPerMm;
  // Keep the lip inside the rubber at extreme angles. The numeric results
  // are independent of these display limits.
  const room = (rubber + widthShift) * 0.9;
  const lipOffset = Math.max(-room, Math.min(room, lipTravel));
  return {
    options, tireOffset, lipOffset, limited: lipTravel !== lipOffset || projected !== widthShift,
    x: p.centerX * scale, y: p.centerY * scale, aspect, shear: p.shear ?? 0, widthShift,
    radius, target, rim, targetRim,
    hub: Math.min(radius * (p.hubRatio ?? 0), rim * 0.8, targetRim * 0.8),
    // Blend out just beyond the larger tread edge. For a smaller tire use
    // the actual nearby wheel well/road to fill the newly visible crescent.
    limit: Math.max(radius, target) + Math.max(2, radius * 0.045),
  };
}

type Mapping = ReturnType<typeof wheelMapping>;

/** Inverse warp. Match the rim, rubber and background at both boundaries. */
export function sourceRadius(r: number, m: Mapping): number {
  // Leave the hub fixed and stretch the spokes up to the proposed rim lip.
  if (r <= m.hub) return r;
  if (r <= m.targetRim) return m.hub + (r - m.hub) * (m.rim - m.hub) / (m.targetRim - m.hub);
  if (r < m.target) {
    return m.rim + (r - m.targetRim) * (m.radius - m.rim) / (m.target - m.targetRim);
  }
  if (r >= m.limit) return r;
  return m.radius + (r - m.target) * (m.limit - m.radius) / (m.limit - m.target);
}

export interface Raster {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export function wheelBounds({ width, height }: Pick<Raster, 'width' | 'height'>, m: Mapping) {
  const margin = Math.max(2, m.target * 0.045);
  const extent = m.limit * Math.hypot(m.aspect, m.shear) + Math.abs(m.tireOffset) +
    Math.max(0, m.widthShift) + margin;
  return {
    left: Math.max(0, Math.floor(m.x - extent)), right: Math.min(width, Math.ceil(m.x + extent)),
    top: Math.max(0, Math.floor(m.y - m.limit)), bottom: Math.min(height, Math.ceil(m.y + m.limit)),
  };
}

/** Inverse-map each row between the shifted rim lip, tire shoulder and
 * stationary background. Sample only from the untouched source photo. */
export function remapWheel(original: Raster, out: Uint8ClampedArray, m: Mapping) {
  const paint = m.options.design || m.options.finish;
  if (m.target === m.radius && m.targetRim === m.rim && !m.widthShift &&
      !m.tireOffset && !m.lipOffset && !paint) return;
  const { width, data } = original;
  const { left, right, top, bottom } = wheelBounds(original, m);
  const margin = Math.max(2, m.target * 0.045);
  const feather = Math.min(0.15, 1 / (m.targetRim * Math.sqrt(m.aspect)));
  for (let y = top; y < bottom; y++) {
    const dy = y + 0.5 - m.y;
    const tilt = dy * m.shear;
    const chord = Math.sqrt(Math.max(0, m.target ** 2 - dy ** 2));
    const shift = m.widthShift * chord / m.target;
    const lip = m.aspect * Math.sqrt(Math.max(0, m.targetRim ** 2 - dy ** 2));
    const edge = m.aspect * chord + shift;
    const center = m.tireOffset * Math.min(1, (m.limit - Math.abs(dy)) / (m.limit - m.target));
    const face = center + m.lipOffset * Math.max(0, Math.min(1,
      (m.target - Math.abs(dy)) / (m.target - m.targetRim)));
    const end = Math.max(m.aspect * chord, edge + Math.abs(center)) + margin;
    for (let x = left; x < right; x++) {
      const projectedX = x + 0.5 - m.x - tilt;
      const local = projectedX - face;
      const side = local < 0 ? -1 : 1;
      const distance = projectedX * side;
      const shoulder = edge + center * side;
      const rim = lip + face * side;
      let displacement = 0;
      if (distance <= rim) {
        displacement = face;
      } else if (distance < shoulder) {
        const weight = (distance - rim) / (shoulder - rim);
        displacement = face + (center + side * shift - face) * weight;
      } else if (distance < end) {
        displacement = (center + side * shift) * (end - distance) / (end - shoulder);
      }
      const dx = projectedX - displacement + tilt;
      const r = Math.hypot((dx - tilt) / m.aspect, dy);
      if (!displacement && r >= m.limit) continue;
      const factor = r ? sourceRadius(r, m) / r : 1;
      const u = Math.max(0, Math.min(width - 1, m.x + dx * factor - 0.5));
      const v = Math.max(0, Math.min(original.height - 1, m.y + dy * factor - 0.5));
      const ix = Math.floor(u), iy = Math.floor(v);
      const a = u - ix, b = v - iy;
      const tl = (iy * width + ix) * 4;
      const tr = ix + 1 < width ? tl + 4 : tl;
      const row = iy + 1 < original.height ? width * 4 : 0;
      const offset = (y * width + x) * 4;
      for (let c = 0; c < 4; c++) {
        const top = data[tl + c] * (1 - a) + data[tr + c] * a;
        const lower = data[tl + row + c] * (1 - a) + data[tr + row + c] * a;
        out[offset + c] = top * (1 - b) + lower * b;
      }
      if (paint && r < m.targetRim) {
        paintFace(out, offset, local / (m.aspect * m.targetRim), dy / m.targetRim,
          r / m.targetRim, m.options, feather);
      }
    }
  }
}
