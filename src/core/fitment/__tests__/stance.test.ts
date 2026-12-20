import { edgeChanges, inferOutward, projection, validOptions, validWheel } from '../stance';
import { wheelMapping, remapWheel } from '../remap';
import { parseTireSize } from '../size';
import { composeRaster, previewFrame } from '../../../features/wheels/preview';

const fitted = parseTireSize('225/45R17')!;
const fittedWheel = { widthIn: 8, offsetMm: 35 };
const wheel = { widthIn: 9, offsetMm: 20 };
const p = { centerX: 60.5, centerY: 70.5, pixelsPerInch: 5, widthRatio: 0.6, lipRatio: 0.7, hubRatio: 0.1 };
const far = { ...p, centerX: 170.5, pixelsPerInch: 3, widthRatio: 0.45 };
const photo = { uri: 'test', calibration: { ...p, secondWheel: far, imageWidth: 230, imageHeight: 140 },
  createdAt: '', fittedTireSize: fitted.raw, fittedWheel };

it('separates lip travel from the estimated section change on the same tire', () => {
  const delta = edgeChanges(fitted, fitted, { wheel, fittedWheel });
  expect(delta.stance?.pokeDeltaMm).toBeCloseTo(27.7);
  expect(delta.stance?.innerClearanceDeltaMm).toBeCloseTo(-2.3);
  expect(delta.tireOuter).toBeCloseTo(20.08);
  expect(delta.tireInner).toBeCloseTo(-9.92);
  expect(delta.spread).toBeCloseTo(10.16);
});

it('uses nominal width for a different tire and supports negative ET crossing zero', () => {
  const delta = edgeChanges(fitted, parseTireSize('255/40R17')!, {
    fittedWheel: { ...wheel, offsetMm: -10 }, wheel: fittedWheel,
  });
  expect(delta.tireOuter).toBe(-30);
  expect(delta.tireInner).toBe(60);
  expect(delta.spread).toBe(0);
  expect(delta.stance?.pokeDeltaMm).toBeCloseTo(-57.7);
});

it('projects offset by the angle of each wheel and preserves the side view', () => {
  const options = projection(photo, { wheel: { ...fittedWheel, offsetMm: 9.6 } });
  const map = wheelMapping(p, fitted, fitted, 1, options);
  expect(map.tireOffset).toBeCloseTo(4);
  expect(map.lipOffset).toBeCloseTo(0);
  expect(wheelMapping(far, fitted, fitted, 1, options).tireOffset).toBeCloseTo(3 * Math.sqrt(1 - 0.45 ** 2));
  expect(wheelMapping(p, fitted, fitted, 0.5, { ...options, outward: -1 }).tireOffset).toBeCloseTo(-2);
  expect(wheelMapping({ ...p, widthRatio: 1 }, fitted, fitted, 1, options).tireOffset).toBe(0);
  expect(wheelMapping(p, fitted, fitted, 1, { wheel }).tireOffset).toBe(0);
});

it('handles reversed detection order, mirrored photos and a manual direction override', () => {
  expect(inferOutward(photo.calibration)).toBe(1);
  expect(inferOutward({ ...photo.calibration, ...far, secondWheel: p })).toBe(1);
  expect(inferOutward({ ...photo.calibration, centerX: 200 })).toBe(-1);
  expect(projection({ ...photo, outward: -1 }).outward).toBe(-1);
});

const image = { width: 230, height: 140,
  data: Uint8ClampedArray.from({ length: 230 * 140 * 4 }, (_, i) => i % 4 === 3 ? 255 : (i >> 2) % 230) };

it.each([1, -1] as const)('translates the face once along a projected axis of %i without a ghost', outward => {
  const m = wheelMapping(p, fitted, fitted, 1, { fittedWheel, wheel: { widthIn: 8, offsetMm: 9.6 }, outward });
  const out = image.data.slice();
  remapWheel(image, out, m);
  const line = (x: number) => out[(70 * image.width + x) * 4];
  expect(line(60 + outward * 4)).toBe(60);
  expect(line(60)).toBe(60 - outward * 4);
  expect(line(0)).toBe(0);
  expect(line(119)).toBe(119);
  for (let x = 1; x < 120; x++) expect(line(x)).toBeGreaterThanOrEqual(line(x - 1));
});

it('bounds extreme projections and preserves the numerical comparison', () => {
  const options = { fittedWheel, wheel: { widthIn: 14, offsetMm: -25 } };
  const m = wheelMapping({ ...p, widthRatio: 0.14 }, fitted, fitted, 1, options);
  expect(m.limited).toBe(true);
  expect(m.lipOffset + m.aspect * m.targetRim).toBeLessThan(m.aspect * m.target + m.widthShift);
  expect(edgeChanges(fitted, fitted, options).stance?.pokeDeltaMm).toBeCloseTo(136.2);
});

it.each(['five', 'multi', 'split'] as const)('renders %s on both wheels without modifying the original', design => {
  const before = image.data.slice();
  const result = composeRaster(image, photo, fitted.raw, { finish: 'bronze', design });
  for (const x of [60, 170]) {
    const center = (70 * image.width + x) * 4;
    expect(result.data[center]).toBeGreaterThan(result.data[center + 2]);
    expect(result.data[center + 3]).toBe(255);
  }
  expect(image.data.every((v, i) => v === before[i])).toBe(true);
  expect(result.data[0]).toBe(image.data[0]);
  expect(result.bounds).toHaveLength(2);
  expect(previewFrame(photo, 340, 1).image.left).toBeLessThan(0);
});

it('can change only the finish and does not repaint rubber', () => {
  const result = composeRaster(image, photo, fitted.raw, { finish: 'graphite' });
  const center = (70 * image.width + 60) * 4;
  expect(result.data[center]).toBeLessThan(image.data[center]);
  expect(result.data[center + 32 * 4]).toBe(image.data[center + 32 * 4]);
});

it('rejects corrupt or unsupported wheel settings', () => {
  expect(validWheel({ widthIn: NaN, offsetMm: 0 })).toBe(false);
  expect(validWheel({ widthIn: 8, offsetMm: -15 })).toBe(true);
  expect(validOptions({ wheel: { widthIn: 9 } })).toBe(false);
  expect(validOptions({ design: 'constructor' })).toBe(false);
  expect(validOptions({ finish: 'rust' })).toBe(false);
});
