import { parseTireSize } from '..';
import { placements, remapWheel, sourceRadius, wheelMapping } from '../remap';
import { adjustGuide, calibrationCrop, dragPatch, placement, radiusTo, separated, startDrag, toGuide } from '../../../features/wheels/calibration';

const fitted = parseTireSize('225/45R17')!;
const guide = { x: 30.5, y: 25.5, r: 18, width: 0.8, lip: 0.68 };
const first = placement(guide, fitted);
const photo = { ...first, imageWidth: 120, imageHeight: 50 };

it('preserves measured centres and scales for both wheels and older single-wheel photos', () => {
  expect(placements(photo)).toEqual([photo]);
  const other = { ...guide, x: 92, r: 15, width: 0.7 };
  const both = { ...photo, secondWheel: placement(other, fitted) };
  const guides = placements(both).map((p) => toGuide(p, fitted));
  expect(guides[0].r).toBeCloseTo(18);
  expect(guides[1].r).toBeCloseTo(15);
  expect(guides[1].x).toBe(92);
  expect(separated(guides)).toBe(true);
  expect(separated([guide, guide])).toBe(false);
});

it('allows close projected tires only when the guides are clear of one another', () => {
  const near = { x: 120, y: 150, r: 48, width: 0.34, shear: -0.04 };
  const far = { x: 166, y: 133, r: 35, width: 0.15 };
  expect(separated([near, far])).toBe(true);
  expect(separated([near, { ...far, x: 135 }])).toBe(false);
  expect(separated([near, { ...far, x: 148, shear: 0.4 }])).toBe(false);
});

it('keeps a zoom crop inside the photo and uses the ellipse when dragging the outer handle', () => {
  const image = { width: 120, height: 50 };
  const crop = calibrationCrop(image, { ...guide, x: 119 });
  expect(crop.left + crop.width).toBeCloseTo(image.width);
  expect(crop.top + crop.height).toBeLessThanOrEqual(image.height);
  expect(calibrationCrop(image)).toEqual({ ...image, left: 0, top: 0 });
  expect(radiusTo(guide, { x: guide.x + guide.width * guide.r, y: guide.y })).toBeCloseTo(guide.r);
  expect(adjustGuide(guide, { x: -5, y: 500 }, 120, 50)).toMatchObject({ x: 0, y: 50 });
});

it('keeps the same tilt in saved guides, touch coordinates and the resized preview', () => {
  const tilt = { ...guide, shear: 0.4, width: 0.6 };
  const saved = placement(tilt, fitted);
  const restored = toGuide(saved, fitted);
  expect(restored.shear).toBeCloseTo(0.4);
  expect(radiusTo(restored, { x: guide.x + 0.4 * guide.r, y: guide.y + guide.r })).toBeCloseTo(guide.r);
  const m = wheelMapping(saved, fitted, parseTireSize('225/45R20')!, 1);
  const width = 64, height = 50;
  const data = Uint8ClampedArray.from({ length: width * height * 4 }, (_, i) => (i >> 2) % width * 4);
  const out = data.slice();
  remapWheel({ width, height, data }, out, m);
  // At the same height only the point inside the tilted ellipse should move.
  const changed = (x: number) => out[(36 * width + x) * 4] !== data[(36 * width + x) * 4];
  expect(changed(42)).toBe(true);
  expect(changed(18)).toBe(false);
});

it('switches wheels on touch, keeps the grab offset and allows a first edge tap', () => {
  const second = { ...guide, x: 92, r: 16, width: 1 };
  const guides = [guide, second];
  const touch = { x: 110, y: guide.y };
  const gesture = startDrag(guides, 0, touch);
  expect(gesture.index).toBe(1);
  expect(dragPatch(gesture, touch)).toEqual({ r: 16 });
  expect(dragPatch(gesture, { ...touch, x: 115 })).toEqual({ r: 21 });
  const hub = startDrag(guides, 0, second);
  expect(dragPatch(hub, { ...second, x: 95 })).toEqual({ x: 95, y: guide.y });
  const edge = startDrag([{ ...second, r: 0 }], 0, touch);
  expect(dragPatch(edge, touch)).toEqual({ r: 18 });
});

it.each(['225/40R18', '215/40R16', '245/50R18'])('maps the rim, tread and background continuously for %s', (size) => {
  const m = wheelMapping(first, fitted, parseTireSize(size)!, 0.5);
  expect(m.x).toBeCloseTo(guide.x / 2);
  expect(m.radius).toBeCloseTo(9);
  expect(sourceRadius(0, m)).toBe(0);
  expect(sourceRadius(m.targetRim, m)).toBeCloseTo(m.rim);
  expect(sourceRadius(m.target, m)).toBeCloseTo(m.radius);
  expect(sourceRadius(m.limit, m)).toBeCloseTo(m.limit);
  for (let r = 0.2; r <= m.limit; r += 0.2) {
    expect(sourceRadius(r, m)).toBeGreaterThan(sourceRadius(r - 0.2, m));
  }
});

it('projects section width separately for each angle and scale at fixed diameter', () => {
  const base = parseTireSize('33x10.50R17')!;
  const wider = parseTireSize('33x12.50R17')!;
  const map = (widthRatio: number, scale = 1) =>
    wheelMapping({ ...first, pixelsPerInch: 4, widthRatio }, base, wider, scale);
  expect(map(1).widthShift).toBe(0);
  expect(map(1.05).widthShift).toBe(0);
  expect(map(0.6).widthShift).toBeCloseTo(3.2);
  expect(map(0.6, 0.5).widthShift).toBeCloseTo(1.6);
  expect(map(0.3).widthShift).toBeGreaterThan(map(0.6).widthShift);
  const narrow = wheelMapping({ ...first, widthRatio: 0.14 }, wider, parseTireSize('33x6R17')!, 1);
  expect(narrow.widthShift).toBeLessThan(0);
  expect(narrow.target * narrow.aspect + narrow.widthShift).toBeGreaterThan(narrow.targetRim * narrow.aspect);
});

it.each([['33x12.50R17', -1], ['33x8.50R17', 1]] as const)(
  'moves both shoulders for %s without moving the hub, rim, top or background', (size, direction) => {
    const width = 150, height = 150;
    const data = Uint8ClampedArray.from({ length: width * height * 4 }, (_, i) => (i >> 2) % width);
    const out = data.slice();
    const cal = { ...first, centerX: 75.5, centerY: 75.5, pixelsPerInch: 4, widthRatio: 0.6, shear: 0.2 };
    const m = wheelMapping(cal, parseTireSize('33x10.50R17')!, parseTireSize(size)!, 1);
    remapWheel({ width, height, data }, out, m);
    const delta = (x: number, y = 75) => out[(y * width + x) * 4] - x;
    expect(Math.sign(delta(111))).toBe(direction);
    expect(Math.sign(delta(39))).toBe(-direction);
    expect([delta(75), delta(98), delta(88, 9), delta(130)]).toEqual([0, 0, 0, 0]);
  }
);

it('resamples only the two wheel areas from the untouched source, even on repeat previews', () => {
  const width = 120, height = 50;
  const data = Uint8ClampedArray.from({ length: width * height * 4 }, (_, i) => i % 251);
  const original = { width, height, data };
  const out = data.slice();
  remapWheel(original, out, wheelMapping(first, fitted, fitted, 1));
  expect(out.every((v, i) => v === data[i])).toBe(true);
  const draw = () => {
    for (const centerX of [30.5, 90.5]) {
      remapWheel(original, out, wheelMapping({ ...first, centerX }, fitted, parseTireSize('225/35R20')!, 1));
    }
  };
  draw();
  const changed = (x: number) => out[(25 * width + x) * 4] !== data[(25 * width + x) * 4];
  expect([0, 30, 37, 60, 90, 97, 119].map(changed)).toEqual([false, false, true, false, false, true, false]);
  const once = out.slice();
  draw();
  expect(out.every((v, i) => v === once[i])).toBe(true);
});
