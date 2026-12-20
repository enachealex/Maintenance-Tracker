import type { VehiclePhoto, WheelCalibration, WheelDimensions, WheelOptions, WheelUpload } from '../types';
import { stanceDelta } from './geometry';
import type { TireSize } from './types';

export function validWheel(value: unknown): value is WheelDimensions {
  if (!value || typeof value !== 'object') return false;
  const { widthIn, offsetMm } = value as WheelDimensions;
  return Number.isFinite(widthIn) && widthIn >= 3 && widthIn <= 24 &&
    Number.isFinite(offsetMm) && Math.abs(offsetMm) <= 200;
}

export const designs = { five: '5-spoke', split: 'Split 5', multi: 'Multi' };
export const finishes = { silver: 'Silver', graphite: 'Graphite', bronze: 'Bronze' };

export function validUpload(value: unknown): value is WheelUpload {
  if (!value || typeof value !== 'object') return false;
  const { uri, x, y, rx, ry, angle, shift, cleanup } = value as WheelUpload;
  return typeof uri === 'string' && /^(idb:rim-\d+|file:\/\/[^?#]+\/wheel-photos\/rim-\d+\.png)$/.test(uri) &&
    [x, y, rx, ry].every(n => Number.isFinite(n) && n >= 0 && n <= 1) && rx > 0 && ry > 0 &&
    (angle === undefined || Number.isFinite(angle) && Math.abs(angle) <= Math.PI) &&
    (shift === undefined || Number.isFinite(shift) && Math.abs(shift) <= 0.45) &&
    typeof cleanup === 'boolean';
}

export function validOptions(value: unknown): value is WheelOptions {
  if (!value || typeof value !== 'object' || Array.isArray(value) || 'face' in value) return false;
  const { wheel, design, finish, upload } = value as WheelOptions;
  return (upload === undefined || (design === undefined && validUpload(upload))) &&
    (wheel === undefined || validWheel(wheel)) &&
    (design === undefined || typeof design === 'string' && Object.prototype.hasOwnProperty.call(designs, design)) &&
    (finish === undefined || typeof finish === 'string' && Object.prototype.hasOwnProperty.call(finishes, finish));
}

export function wheelLabel(wheel: WheelDimensions) {
  return `${wheel.widthIn}" ET${wheel.offsetMm > 0 ? '+' : ''}${wheel.offsetMm}`;
}

export function optionLabel(options?: WheelOptions) {
  return [options?.wheel && wheelLabel(options.wheel), options?.upload && 'Uploaded wheel',
    options?.design && designs[options.design],
    options?.finish && finishes[options.finish]].filter(Boolean).join(' · ');
}

/** On a single visible side of the car, the axle projects toward the more distant wheel. */
export function inferOutward(c: WheelCalibration): -1 | 1 {
  const b = c.secondWheel;
  return b && (b.centerX - c.centerX) * (c.pixelsPerInch - b.pixelsPerInch) < 0 ? -1 : 1;
}

export function projection(photo: VehiclePhoto, options?: WheelOptions) {
  return { ...options, fittedWheel: photo.fittedWheel, outward: photo.outward ?? inferOutward(photo.calibration) };
}

export type Projection = WheelOptions & Pick<VehiclePhoto, 'fittedWheel' | 'outward'>;

export function edgeChanges(fitted: TireSize, proposed: TireSize, setup: Projection) {
  const from = setup.fittedWheel, to = setup.wheel ?? from;
  const center = from && to ? from.offsetMm - to.offsetMm : 0;
  const stance = from && to ? stanceDelta({ ...from, diameterIn: fitted.rimDiameterIn },
    { ...to, diameterIn: proposed.rimDiameterIn }) : null;
  // For the same tire, a 0.5" change in bead-seat width changes section width
  // by roughly 0.2". Different sizes can use different measuring rims, so
  // compare their nominal sections directly instead of counting width twice.
  const sameSize = fitted.sectionWidthMm === proposed.sectionWidthMm &&
    fitted.rimDiameterIn === proposed.rimDiameterIn && fitted.aspectRatio === proposed.aspectRatio;
  const spread = sameSize && from && to ? (to.widthIn - from.widthIn) * 25.4 * 0.4 : 0;
  const half = (proposed.sectionWidthMm - fitted.sectionWidthMm + spread) / 2;
  return { center, spread, stance, tireOuter: center + half, tireInner: half - center };
}
