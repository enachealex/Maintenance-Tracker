import { WheelPlacement } from '../../core/types';
import { DetectedWheel, geometryOf, pixelsPerInch, TireSize } from '../../core/fitment';
import { rimFraction } from '../../core/fitment/remap';

export type Point = { x: number; y: number };
export type Guide = Point & { r: number; width: number; shear?: number; lip?: number; hub?: number };

/** Preserve measurements in the original image, including downsampling roundoff. */
export function detectedGuide(hit: DetectedWheel, sx: number, sy: number): Guide {
  return {
    x: hit.x * sx, y: hit.y * sy, r: hit.r * sy, width: clamp(hit.widthRatio * sx / sy, 0.14, 1.1),
    shear: hit.shear ? clamp(hit.shear * sx / sy, -0.5, 0.5) : undefined,
    lip: hit.rimRadius / hit.r, hub: hit.hubRadius ? hit.hubRadius / hit.r : undefined,
  };
}

export function toGuide(p: WheelPlacement, size: TireSize): Guide {
  return {
    x: p.centerX, y: p.centerY,
    r: p.pixelsPerInch * geometryOf(size).overallDiameterIn / 2,
    width: p.widthRatio ?? 1, shear: p.shear, lip: p.lipRatio, hub: p.hubRatio,
  };
}

export function placement(g: Guide, size: TireSize): WheelPlacement {
  return {
    centerX: g.x, centerY: g.y, pixelsPerInch: pixelsPerInch(g.r * 2, geometryOf(size)),
    widthRatio: g.width, shear: g.shear, lipRatio: g.lip ?? rimFraction(size), hubRatio: g.hub,
  };
}

export function radiusTo(g: Guide, p: Point) {
  const dy = p.y - g.y;
  return Math.hypot((p.x - g.x - dy * (g.shear ?? 0)) / g.width, dy);
}

export interface GuideDrag {
  index: number;
  mode: 'center' | 'radius';
  start: Point;
  guide: Guide;
}

export function startDrag(guides: Guide[], active: number, p: Point): GuideDrag {
  const current = guides[active];
  if (!current) return { index: active, mode: 'center', start: p, guide: { ...p, width: 1, r: 0 } };
  if (!current.r) return { index: active, mode: 'radius', start: p, guide: current };

  // Touching the other wheel selects it without resizing the first wheel.
  const hit = guides.findIndex((g) => g.r > 0 && radiusTo(g, p) <= g.r * 1.25);
  const index = hit < 0 ? active : hit;
  const guide = guides[index];
  const distance = radiusTo(guide, p);
  return { index, start: p, guide, mode: distance < guide.r * 0.68 ? 'center' : 'radius' };
}

export function dragPatch({ mode, start, guide }: GuideDrag, p: Point): Partial<Guide> {
  if (mode === 'center') return { x: guide.x + p.x - start.x, y: guide.y + p.y - start.y };
  const distance = radiusTo(guide, p);
  if (!guide.r) return { r: distance };
  // A fingertip seldom lands precisely on the ring. Preserve its initial offset.
  return { r: guide.r + (distance - radiusTo(guide, start)) };
}

export function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}

export function adjustGuide(g: Guide, patch: Partial<Guide>, width: number, height: number): Guide {
  const next = { ...g, ...patch };
  const radius = clamp(next.r, 0, Math.min(width, height) * 0.6);
  const ratio = radius && g.r ? g.r / radius : 1;
  return {
    x: clamp(next.x, 0, width), y: clamp(next.y, 0, height),
    r: radius,
    width: clamp(next.width, 0.14, 1.1),
    shear: next.shear === undefined ? undefined : clamp(next.shear, -0.5, 0.5),
    // Editing the rubber boundary should leave measured metal edges in place.
    lip: next.lip === undefined ? undefined : clamp(next.lip * ratio, 0.35, 0.96),
    hub: next.hub === undefined ? undefined : Math.min(next.hub * ratio, 0.34),
  };
}

/** Keep the crop fixed during a drag. All dimensions are in original image pixels. */
export function calibrationCrop(photo: { width: number; height: number }, focus?: Guide) {
  if (!focus) return { left: 0, top: 0, width: photo.width, height: photo.height };
  const width = Math.min(photo.width, photo.height * 1.35, Math.max(4 * focus.r, photo.width / 10));
  const height = width / 1.35;
  return {
    left: clamp(focus.x - width / 2, 0, photo.width - width),
    top: clamp(focus.y - height / 2, 0, photo.height - height),
    width, height,
  };
}

export function separated(guides: Guide[]) {
  if (guides.length < 2) return true;
  const [a, b] = guides;
  // Viewed nearly head-on, the two projected tires can be much closer
  // together than their heights suggest. Check their horizontal bounds.
  const extent = (g: Guide) => g.r * Math.hypot(g.width, g.shear ?? 0);
  return Math.abs(a.x - b.x) >= extent(a) + extent(b) ||
    Math.hypot(a.x - b.x, a.y - b.y) >= a.r + b.r;
}
