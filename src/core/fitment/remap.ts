import { WheelCalibration, WheelPlacement } from '../types';
import { geometryOf } from './geometry';
import { RIM_FLANGE_ALLOWANCE_IN } from './render';
import { TireSize } from './types';

export function placements(c: WheelCalibration): WheelPlacement[] {
  return c.secondWheel ? [c, c.secondWheel] : [c];
}

export function rimFraction(size: TireSize) {
  return Math.min(0.96, (size.rimDiameterIn + RIM_FLANGE_ALLOWANCE_IN) / geometryOf(size).overallDiameterIn);
}

/** All radii and centre coordinates are expressed in output pixels. */
export function wheelMapping(p: WheelPlacement, fitted: TireSize, proposed: TireSize, scale: number) {
  const radius = p.pixelsPerInch * scale * geometryOf(fitted).overallDiameterIn / 2;
  const target = p.pixelsPerInch * scale * geometryOf(proposed).overallDiameterIn / 2;
  const rim = radius * (p.lipRatio ?? rimFraction(fitted));
  const targetRim = Math.min(target * 0.98, rim *
    (proposed.rimDiameterIn + RIM_FLANGE_ALLOWANCE_IN) / (fitted.rimDiameterIn + RIM_FLANGE_ALLOWANCE_IN));
  return {
    x: p.centerX * scale, y: p.centerY * scale, aspect: p.widthRatio ?? 1, shear: p.shear ?? 0,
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

/** Sample only the affected wheel rectangle, always from the untouched original. */
export function remapWheel(original: Raster, out: Uint8ClampedArray, m: Mapping) {
  if (m.target === m.radius && m.targetRim === m.rim) return;
  const { width, height, data } = original;
  const extent = m.limit * Math.hypot(m.aspect, m.shear);
  const left = Math.max(0, Math.floor(m.x - extent));
  const right = Math.min(width, Math.ceil(m.x + extent));
  const bottom = Math.min(height, Math.ceil(m.y + m.limit));
  for (let y = Math.max(0, Math.floor(m.y - m.limit)); y < bottom; y++) {
    const dy = y + 0.5 - m.y;
    for (let x = left; x < right; x++) {
      const dx = x + 0.5 - m.x;
      const r = Math.sqrt(((dx - dy * m.shear) / m.aspect) ** 2 + dy ** 2);
      if (r >= m.limit || r === 0) continue;
      const factor = sourceRadius(r, m) / r;
      const u = Math.max(0, Math.min(width - 1, m.x + dx * factor - 0.5));
      const v = Math.max(0, Math.min(height - 1, m.y + dy * factor - 0.5));
      const ix = Math.floor(u), iy = Math.floor(v);
      const a = u - ix, b = v - iy;
      const tl = (iy * width + ix) * 4;
      const tr = ix + 1 < width ? tl + 4 : tl;
      const row = iy + 1 < height ? width * 4 : 0;
      const offset = (y * width + x) * 4;
      for (let c = 0; c < 4; c++) {
        const top = data[tl + c] * (1 - a) + data[tr + c] * a;
        const lower = data[tl + row + c] * (1 - a) + data[tr + row + c] * a;
        out[offset + c] = top * (1 - b) + lower * b;
      }
    }
  }
}
