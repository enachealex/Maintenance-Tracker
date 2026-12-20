import { WheelCalibration, WheelPlacement } from '../types';
import { geometryOf } from './geometry';
import { RIM_FLANGE_ALLOWANCE_IN } from './render';
import { TireSize } from './types';
import { edgeChanges, Projection } from './stance';
import { applyCutout } from './wheelImport';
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
  const requested = p.pixelsPerInch * scale * geometryOf(proposed).overallDiameterIn / 2;
  const rim = radius * (p.lipRatio ?? rimFraction(fitted));
  // A bad alignment or a very short sidewall must never shrink unchanged metal.
  const targetRim = proposed.rimDiameterIn === fitted.rimDiameterIn ? rim :
    rim * (proposed.rimDiameterIn + RIM_FLANGE_ALLOWANCE_IN) / (fitted.rimDiameterIn + RIM_FLANGE_ALLOWANCE_IN);
  const target = Math.max(requested, targetRim * 1.01);
  const buffer = Math.min(radius - rim, target - targetRim) * 0.22;
  // Project the CHANGE from the photograph. A face-on rim has no visible
  // axle length. The projected scale is different for each wheel in a pair.
  const aspect = p.widthRatio ?? 1;
  const change = edgeChanges(fitted, proposed, options);
  const pxPerMm = p.pixelsPerInch * scale / 25.4 * Math.sqrt(Math.max(0, 1 - aspect * aspect));
  const direction = options.outward ?? 1;
  // Tilt and perspective can hide foreshortening in the width ratio
  // alone. Bound a search for the actual rear shoulder using both cues.
  const section = fitted.sectionWidthMm * p.pixelsPerInch * scale / 25.4;
  const depth = Math.min(radius * 0.9, section * Math.sqrt(Math.max(0, 1 - aspect ** 2) + Math.abs(p.shear ?? 0)));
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
    // Nominal section width is the available proxy for tread width. The
    // photographed strip supplies the initial width in each projected row.
    sectionScale: (proposed.sectionWidthMm + change.spread) / fitted.sectionWidthMm,
    options, tireOffset, lipOffset, buffer, depth,
    limited: target !== requested || lipTravel !== lipOffset || projected !== widthShift,
    x: p.centerX * scale, y: p.centerY * scale, aspect, shear: p.shear ?? 0, widthShift,
    radius, target, rim, targetRim,
    hub: Math.min(radius * (p.hubRatio ?? 0), rim * 0.8, targetRim * 0.8),
    // Blend out just beyond the larger tread edge. For a smaller tire use
    // the actual nearby wheel well/road to fill the newly visible crescent.
    limit: Math.max(radius, target) + Math.max(2, radius * (target < radius ? 0.19 : 0.045)),
  };
}

type Mapping = ReturnType<typeof wheelMapping>;

/** Inverse warp. Match the rim, rubber and background at both boundaries. */
export function sourceRadius(r: number, m: Mapping): number {
  // Leave the hub fixed and stretch the spokes up to the proposed rim lip.
  if (r <= m.hub) return r;
  if (r <= m.targetRim) return m.hub + (r - m.hub) * (m.rim - m.hub) / (m.targetRim - m.hub);
  if (r < m.target) {
    // Keep the lip and the tread blocks at their original thickness. Put
    // the stretch in the sidewall so small guide errors don't smear metal.
    const start = m.targetRim + m.buffer, end = m.target - m.buffer;
    const weight = Math.max(0, Math.min(1, (r - start) / (end - start)));
    return r + (m.rim - m.targetRim) * (1 - weight) + (m.radius - m.target) * weight;
  }
  if (r >= m.limit) return r;
  if (m.target < m.radius) {
    // Cross the old silhouette quickly. Stretch a band of the surrounding
    // road and wheel well into the gap, not the last few rows of tread.
    const span = m.limit - m.radius;
    const transition = Math.min(m.radius - m.target, span * 0.6);
    const t = (r - m.target) / (m.limit - m.target);
    return m.radius + (span - transition) * t + transition * Math.min(1, (r - m.target) / (span * 0.6));
  }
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
    Math.max(0, m.widthShift) + m.depth + margin +
    Math.max(0, m.sectionScale - 1) * (m.depth + (m.target - m.targetRim) * m.aspect);
  return {
    left: Math.max(0, Math.floor(m.x - extent)), right: Math.min(width, Math.ceil(m.x + extent)),
    top: Math.max(0, Math.floor(m.y - m.limit)), bottom: Math.min(height, Math.ceil(m.y + m.limit)),
  };
}

// The far shoulder of an angled tire extends behind the face ellipse.
// Look for a consistent edge against the road so we don't drag neighboring
// bodywork or infer a tread on a side where only the face is visible.
function treadDepth({ data, width, height }: Raster, m: Mapping, side: number) {
  if (m.depth < 2) return 0;
  const hits: number[] = [];
  for (let j = 0; j < 18; j++) {
    const dy = (0.18 + 0.035 * j) * m.radius;
    const y = Math.floor(m.y + dy);
    if (y < 0 || y >= height) continue;
    const edge = m.x + dy * m.shear + side * m.aspect * Math.sqrt(m.radius ** 2 - dy ** 2);
    const read = (d: number) => {
      const x = Math.floor(edge + side * d);
      return x < 0 || x >= width ? NaN : data[(y * width + x) * 4 + 1];
    };
    const step = Math.max(1, m.depth / 18);
    let best = 0, where = 0;
    for (let d = 0; d < m.depth * 1.15; d += step) {
      const a = (read(d - step) + read(d - 2 * step)) / 2;
      const b = Math.min(read(d + step), read(d + 2 * step), read(d + 3 * step), read(d + 4 * step));
      const score = b - a - 0.15 * d;
      if (a < 95 && b > a + 17 && score > best) {
        best = score;
        where = d;
      }
    }
    if (best) hits.push(where);
  }
  if (hits.length < 6) return 0;
  hits.sort((a, b) => a - b);
  return Math.min(m.depth, hits[Math.floor(hits.length / 2)]);
}

/** Inverse-map each row between the shifted rim lip, tire shoulder and
 * stationary background. Sample only from the untouched source photo. */
export function remapWheel(original: Raster, out: Uint8ClampedArray, m: Mapping, uploaded?: Raster) {
  const paint = uploaded || m.options.design || m.options.finish;
  const resize = m.target !== m.radius || m.widthShift || m.tireOffset || (m.sectionScale !== 1 && m.depth >= 2);
  if (!resize && m.targetRim === m.rim && !m.lipOffset && !paint) return;
  const { width, data } = original;
  const { left, right, top, bottom } = wheelBounds(original, m);
  const margin = Math.max(2, m.target * 0.045);
  const rearLeft = resize ? treadDepth(original, m, -1) : 0;
  const rearRight = resize ? treadDepth(original, m, 1) : 0;
  const guard = Math.min(m.buffer, (m.target - m.targetRim + m.widthShift / m.aspect) / 2);
  const feather = Math.min(0.15, 1 / (m.targetRim * Math.sqrt(m.aspect)));
  for (let y = top; y < bottom; y++) {
    const dy = y + 0.5 - m.y;
    const tilt = dy * m.shear;
    const chord = Math.sqrt(Math.max(0, m.target ** 2 - dy ** 2));
    const shift = m.widthShift * chord / m.target;
    const lip = m.aspect * Math.sqrt(Math.max(0, (m.targetRim + guard) ** 2 - dy ** 2));
    const edge = m.aspect * chord + shift;
    const center = m.tireOffset * Math.min(1, (m.limit - Math.abs(dy)) / (m.limit - m.target));
    const face = center + m.lipOffset * Math.max(0, Math.min(1,
      (m.target - Math.abs(dy)) / (m.target - m.targetRim)));
    const base = m.aspect * chord;
    const end = Math.max(base, edge + Math.abs(center)) + margin;
    // Tread blocks wrap around the shoulder, inside the projected face
    // ellipse. Move their two edges in opposite directions about the axle.
    const wrap = Math.min((base - lip) * 0.5, (m.target - m.targetRim) * m.aspect * 0.5);
    const start = base - wrap;
    const scale = (m.sectionScale - 1) * 0.5 * chord / m.target;
    for (let x = left; x < right; x++) {
      const projectedX = x + 0.5 - m.x - tilt;
      const local = projectedX - face;
      const side = local < 0 ? -1 : 1;
      const distance = projectedX * side;
      const depth = side < 0 ? rearLeft : rearRight;
      const shoulder = edge + center * side;
      const rim = lip + face * side;
      let displacement = 0;
      if (distance <= rim) {
        displacement = face;
      } else if (depth > 0 && chord > 0) {
        const span = wrap + depth;
        const delta = Math.max(-span * 0.44, span * scale);
        // If the sidewall runs out of room, send the remaining growth
        // toward the far edge rather than clipping the width of the tread.
        const inner = Math.min(delta, Math.max(0, (start + center * side - rim) * 0.85));
        const outer = 2 * delta - inner;
        const near = start + center * side - inner;
        const far = base + depth + center * side + outer;
        const stop = Math.max(base + depth, far) + margin;
        if (distance < near) {
          displacement = face + (center - side * inner - face) * (distance - rim) / (near - rim);
        } else if (distance < far) {
          displacement = center + side * (2 * delta * (distance - near) / (far - near) - inner);
        } else if (distance < stop) {
          displacement = (center + side * outer) * (stop - distance) / (stop - far);
        }
      } else if (distance < shoulder) {
        const weight = (distance - rim) / (shoulder - rim);
        displacement = face + (center + side * shift - face) * weight;
      } else if (distance < end + depth) {
        displacement = (center + side * shift) * Math.min(1, (end + depth - distance) / (end - shoulder));
      }
      // Undo section width before applying the radial tire-height warp.
      const strip = side * Math.min(depth, Math.max(0, distance - displacement * side - base));
      const dx = projectedX - displacement + tilt - strip;
      const r = Math.hypot((dx - tilt) / m.aspect, dy);
      if (!displacement && r >= m.limit) continue;
      if (!paint && !displacement && m.rim === m.targetRim && r <= m.rim) continue;
      const factor = r ? sourceRadius(r, m) / r : 1;
      const u = Math.max(0, Math.min(width - 1, m.x + dx * factor + strip - 0.5));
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
        const u = local / (m.aspect * m.targetRim), v = dy / m.targetRim, t = r / m.targetRim;
        if (uploaded) applyCutout(out, offset, uploaded, u, v, t, feather);
        if (!uploaded || m.options.finish) paintFace(out, offset, u, v, t, m.options, feather);
      }
    }
  }
}
