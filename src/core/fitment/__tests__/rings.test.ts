import { detectWheels, parseTireSize } from '..';
import { distantWheel } from '../perspective';
import { sourceRadius, wheelMapping } from '../remap';
import { adjustGuide, detectedGuide, placement, toGuide } from '../../../features/wheels/calibration';

type Wheel = { x: number; y: number; tire: number; rim: number; aspect: number; shear?: number; face: number; gap?: number };

// Dark wheel wells, road, spokes and a centre cap. The detector receives
// only the finished RGBA raster. No geometry hints are passed with it.
function scene(wheels: Wheel[], noise = 12) {
  const width = 400, height = 235;
  const data = new Uint8ClampedArray(width * height * 4);
  let seed = 77;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let v = y > 185 ? 84 : (y > 65 && y < 181 ? 160 : 201);
      for (const wheel of wheels) {
        const dy = y - wheel.y;
        const dx = (x - wheel.x - dy * (wheel.shear ?? 0)) / wheel.aspect;
        const distance = Math.hypot(dx, dy);
        if (distance < wheel.tire * 1.08 && dy < 0) v = 9;
        if (distance <= wheel.tire) v = 28;
        if (distance <= wheel.rim) v = wheel.face;
        if (distance < wheel.rim - 2 && Math.cos(10 * Math.atan2(dx, dy)) < 0.28) v = wheel.gap ?? 19;
        if (distance < wheel.rim * 0.21) v = 120;
      }
      seed = seed * 16807 % 2147483647;
      const i = (y * width + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = v + (seed / 2147483647 - 0.5) * noise;
      data[i + 3] = 255;
    }
  }
  return { width, height, data };
}

it.each([[1, 213, 12], [0.85, 213, 15], [1, 80, 20]])(
  'locates the hub, metal lip and tread for two wheels with aspect %f, brightness %i and noise %i',
  (aspect, face, noise) => {
    const wheels = [
      { x: 88, y: 168, tire: 44, rim: 31, aspect, face },
      { x: 307, y: 165, tire: 43, rim: 30, aspect, face },
    ];
    const hits = detectWheels(scene(wheels, noise));
    expect(hits).toHaveLength(2);
    wheels.forEach((wheel, i) => {
      const hit = hits[i];
      expect(Math.hypot(hit.x - wheel.x, hit.y - wheel.y)).toBeLessThan(2);
      expect(Math.abs(hit.r - wheel.tire)).toBeLessThanOrEqual(2);
      expect(Math.abs(hit.rimRadius - wheel.rim)).toBeLessThanOrEqual(1);
      expect(Math.abs(hit.widthRatio - aspect)).toBeLessThan(0.07);
      expect(hit.hubRadius).toBeGreaterThan(4);
    });
  },
);

it('keeps narrow dark rims aligned through detection, editing and saving', () => {
  const wheels = [
    { x: 88, y: 168, tire: 44, rim: 31, aspect: 0.38, shear: -0.12, face: 80 },
    { x: 307, y: 165, tire: 43, rim: 30, aspect: 0.38, shear: 0.12, face: 80 },
  ];
  const hits = detectWheels(scene(wheels, 8));
  expect(hits).toHaveLength(2);
  const size = parseTireSize('225/45R17')!;
  wheels.forEach((wheel, index) => {
    const hit = hits[index];
    expect(Math.hypot(hit.x - wheel.x, hit.y - wheel.y)).toBeLessThan(2);
    expect(Math.abs(hit.r - wheel.tire)).toBeLessThanOrEqual(2);
    expect(Math.abs(hit.rimRadius - wheel.rim)).toBeLessThanOrEqual(1);
    expect(Math.abs(hit.widthRatio - wheel.aspect)).toBeLessThan(0.04);
    expect(Math.abs(hit.shear! - wheel.shear)).toBeLessThan(0.04);
    const guide = adjustGuide(detectedGuide(hit, 2, 2), { x: 250 }, 800, 470);
    const saved = placement(guide, size);
    expect(toGuide(saved, size).width).toBeCloseTo(hit.widthRatio);
    expect(wheelMapping(saved, size, size, 1).aspect).toBeCloseTo(hit.widthRatio);
  });
});

it.each([
  { aspect: 0.8, shear: -0.02, face: 40 },
  { aspect: 0.16, shear: 0.3, face: 192 },
])('preserves the projected wheel at brightness $face and width $aspect', ({ aspect, shear, face }) => {
  const wheels = [
    { x: 88, y: 168, tire: 44, rim: 34, aspect, shear, face, gap: 5 },
    { x: 307, y: 165, tire: 43, rim: 33, aspect, shear, face, gap: 5 },
  ];
  const hits = detectWheels(scene(wheels, 8));
  expect(hits).toHaveLength(2);
  const size = parseTireSize('225/45R17')!;
  wheels.forEach((wheel, index) => {
    const hit = hits[index];
    expect(Math.hypot(hit.x - wheel.x, hit.y - wheel.y)).toBeLessThan(2);
    expect(Math.abs(hit.r - wheel.tire)).toBeLessThanOrEqual(2);
    expect(Math.abs(hit.rimRadius - wheel.rim)).toBeLessThanOrEqual(wheel.rim * 0.1);
    expect(Math.abs(hit.widthRatio - aspect)).toBeLessThan(0.04);
    expect(Math.abs(hit.shear! - shear)).toBeLessThan(0.06);
    const guide = adjustGuide(detectedGuide(hit, 2, 2), { x: 250 }, 800, 470);
    const saved = placement(guide, size);
    expect(toGuide(saved, size).width).toBeCloseTo(hit.widthRatio);
    expect(wheelMapping(saved, size, size, 1).aspect).toBeCloseTo(hit.widthRatio);
  });
});

it('fits a slanted rim and measures the tire on the same axis', () => {
  const wheel = { x: 96, y: 164, tire: 48, rim: 32, aspect: 0.8, shear: -0.2, face: 190 };
  const [hit] = detectWheels(scene([wheel], 8));
  expect(Math.hypot(hit.x - wheel.x, hit.y - wheel.y)).toBeLessThan(2);
  expect(Math.abs(hit.r - wheel.tire)).toBeLessThanOrEqual(2);
  expect(Math.abs(hit.rimRadius - wheel.rim)).toBeLessThanOrEqual(1);
  expect(Math.abs(hit.shear! - wheel.shear)).toBeLessThan(0.05);
});

it.each([1, 0.38])('ignores hollow chrome badges at projected width %f', (aspect) => {
  const image = scene([], 0);
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const r = Math.min(Math.hypot((x - 130) / aspect, y - 140), Math.hypot((x - 270) / aspect, y - 140));
      if (r > 27) continue;
      const i = 4 * (y * image.width + x);
      image.data.fill(r >= 16 && r <= 19 ? 210 : 21, i, i + 3);
    }
  }
  expect(detectWheels(image)).toEqual([]);
});

it.each([false, true])('rejects a dark badge with a bright center, adjacent wheel present = %s', (withWheel) => {
  const wheel = { x: 277, y: 160, tire: 40, rim: 31, aspect: 0.45, face: 178 };
  const image = scene(withWheel ? [wheel] : [], 5);
  const aspect = withWheel ? 0.17 : 0.8;
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const r = Math.hypot((x - 356) / aspect, y - 141);
      if (r > 28) continue;
      const i = 4 * (y * image.width + x);
      image.data.fill(r > 20 ? 21 : r > 16 ? 64 : r < 5 ? 110 : 5, i, i + 3);
    }
  }
  const hits = detectWheels(image);
  expect(hits).toHaveLength(withWheel ? 1 : 0);
  if (withWheel) expect(Math.hypot(hits[0].x - wheel.x, hits[0].y - wheel.y)).toBeLessThan(2);
});

it('handles a close-up and preserves the hub while changing the wheel and tire', () => {
  const hits = detectWheels(scene([{ x: 207, y: 120, tire: 100, rim: 75, aspect: 0.8, face: 185 }], 8));
  expect(hits).toHaveLength(1);
  const guide = detectedGuide(hits[0], 3, 3);
  expect(guide.r).toBeCloseTo(300);
  expect(guide.lip).toBeCloseTo(0.75);
  const larger = adjustGuide(guide, { r: 320 }, 1200, 705);
  expect(larger.lip! * larger.r).toBeCloseTo(225);
  const size = parseTireSize('225/45R17')!;
  const stored = placement(guide, size);
  expect(toGuide(stored, size).hub).toBe(guide.hub);
  const map = wheelMapping(stored, size, parseTireSize('225/40R18')!, 1);
  expect(map.hub).toBeGreaterThan(0);
  expect(sourceRadius(map.hub * 0.8, map)).toBeCloseTo(map.hub * 0.8);
  expect(sourceRadius(map.targetRim, map)).toBeCloseTo(225);
});

it('distinguishes a bright sidewall rib from the actual metal lip', () => {
  const image = scene([{ x: 202, y: 144, tire: 44, rim: 29, aspect: 1, face: 185 }], 0);
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const r = Math.hypot(x - 202, y - 144);
      if (r <= 36 || r > 44) continue;
      const i = 4 * (y * image.width + x);
      image.data.fill(r > 40 ? 10 : 75, i, i + 3);
    }
  }
  const [wheel] = detectWheels(image, 0.73);
  expect(Math.abs(wheel.rimRadius - 29)).toBeLessThanOrEqual(2);
  expect(Math.abs(wheel.r - 44)).toBeLessThanOrEqual(2);
});

it('locates a motion-blurred companion even when the photo cuts off part of the tread', () => {
  const near = { x: 112, y: 161, tire: 50, rim: 33, aspect: 0.61, face: 174 };
  const far = { x: 387, y: 147, tire: 34, rim: 22, aspect: 0.4, face: 190 };
  const { width, height, data } = scene([near, far], 6);
  expect(far.x + far.tire * far.aspect).toBeGreaterThan(width);
  const pixels = new Uint8Array(width * height);
  for (let i = 0; i < pixels.length; i++) {
    let sum = 0;
    for (let dx = -2; dx <= 2; dx++) {
      const column = Math.max(0, Math.min(width - 1, i % width + dx));
      sum += data[4 * (i - i % width + column)];
    }
    pixels[i] = Math.round(sum / 5);
  }
  const hit = distantWheel({ width, height, pixels }, {
    x: near.x, y: near.y, r: near.tire, rimRadius: near.rim, widthRatio: near.aspect, score: 1,
  });
  expect(hit).toBeDefined();
  expect(Math.hypot(hit!.x - far.x, hit!.y - far.y)).toBeLessThan(2.5);
  expect(Math.abs(hit!.rimRadius - far.rim)).toBeLessThanOrEqual(2);
  expect(Math.abs(hit!.r - far.tire)).toBeLessThanOrEqual(2);
  expect(Math.abs(hit!.widthRatio - far.aspect)).toBeLessThan(0.08);
});

it('rejects a noisy scene with no concentric wheels', () => {
  expect(detectWheels(scene([], 100))).toEqual([]);
});
