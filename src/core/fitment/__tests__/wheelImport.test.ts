import { cutout, locateWheel } from '../wheelImport';
import { validOptions } from '../stance';
import { composeRaster } from '../../../features/wheels/preview';

function product(background: number, alpha = 255) {
  const width = 240, height = 180, data = new Uint8ClampedArray(width * height * 4);
  const metal = background > 127 ? [36, 28, 20, 255] : [218, 160, 120, 255];
  for (let i = 0; i < width * height; i++) {
    const u = (i % width - 140) / 56, v = (Math.floor(i / width) - 76) / 64;
    const d = Math.hypot(u, v);
    const solid = d < 0.22 || (d < 1 && (d > 0.85 || Math.abs(u) < 0.09 || Math.abs(v) < 0.09));
    data.set(solid ? metal : [background, background, background, alpha], i * 4);
  }
  return { width, height, data };
}

it.each([[255, 255], [0, 255], [0, 0]])('isolates a product on background %i with alpha %i', (color, opacity) => {
  const source = product(color, opacity);
  const crop = locateWheel(source)!;
  expect(crop.x * source.width).toBeCloseTo(140.5, 0);
  expect(crop.y * source.height).toBeCloseTo(76.5, 0);
  expect(Math.abs(crop.rx * source.width - 56)).toBeLessThan(2);
  expect(Math.abs(crop.ry * source.height - 64)).toBeLessThan(2);
  const face = cutout(source, crop);
  const at = (x: number, y: number) => 4 * (Math.floor(x * face.width) + Math.floor(y * face.height) * face.width);
  expect(face.data[3]).toBe(0);
  expect(face.data[at(0.5, 0.5) + 3]).toBe(255);
  expect(face.data[at(0.5, 0.76) + 3]).toBe(255);
  expect(face.data[at(0.7, 0.7) + 3]).toBe(0);
  expect(cutout(source, { ...crop, cleanup: false }).data[at(0.7, 0.7) + 3]).toBe(opacity);
});

function angledProduct(angle = 0) {
  const width = 300, height = 260, data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const dx = i % width - 150, dy = Math.floor(i / width) - 130;
    const x = 150 + dx * Math.cos(angle) + dy * Math.sin(angle);
    const y = 130 - dx * Math.sin(angle) + dy * Math.cos(angle);
    const u = (x - 183) / 78, v = (y - 130) / 105;
    const d = Math.hypot(u, v);
    const barrel = x <= 183 && Math.hypot(Math.max(0, 105 - x) / 78, v) < 1;
    const spoke = Math.abs(Math.sin(4 * Math.atan2(v, u))) < 0.3;
    const color = d >= 1 ? (barrel ? 54 : 255) : d < 0.12 ? 255 :
      d > 0.93 || d < 0.28 || spoke ? 17 : d > 0.85 ? 77 : 255;
    data.set([color, color, color, 255], 4 * i);
  }
  return { width, height, data };
}

it.each([-0.5, 0.5])('selects the front face when the barrel is tilted by %s radians', angle => {
  const source = angledProduct(angle);
  const crop = locateWheel(source)!;
  const x = 150.5 + 33 * Math.cos(angle), y = 130.5 + 33 * Math.sin(angle);
  expect(Math.hypot(crop.x * source.width - x, crop.y * source.height - y)).toBeLessThan(3);
  expect(Math.abs((crop.angle ?? 0) - angle)).toBeLessThan(0.07);
  expect(Math.abs(crop.rx * source.width - 78)).toBeLessThan(2);
});

it('isolates a black face from a deep barrel and clears the center bore', () => {
  const source = angledProduct();
  const crop = locateWheel(source)!;
  expect(Math.abs(crop.x * source.width - 183.5)).toBeLessThan(2);
  expect(Math.abs(crop.y * source.height - 130.5)).toBeLessThan(2);
  expect(Math.abs(crop.rx * source.width - 78)).toBeLessThan(2);
  expect(Math.abs(crop.ry * source.height - 105)).toBeLessThan(2);
  const face = cutout(source, crop);
  const at = (u: number) => 4 * (Math.floor(u * face.width) + Math.floor(face.height / 2) * face.width);
  expect(face.data[at(0.5) + 3]).toBe(0);
  expect(face.data[at(0.4) + 3]).toBe(255);
  expect(face.data[at(0.02)]).toBe(17);
});

it('rejects empty images, incompatible designs and nonlocal or malformed uploads', () => {
  const blank = product(255);
  blank.data.fill(255);
  expect(locateWheel(blank)).toBeNull();
  const upload = { ...locateWheel(product(0))!, uri: 'idb:rim-42' };
  expect(validOptions({ upload, finish: 'bronze' })).toBe(true);
  expect(validOptions({ upload, design: 'five' })).toBe(false);
  expect(validOptions({ upload: { ...upload, rx: 0 } })).toBe(false);
  expect(validOptions({ upload: { ...upload, angle: Infinity } })).toBe(false);
  expect(validOptions({ upload: { ...upload, shift: 0.5 } })).toBe(false);
  expect(validOptions({ upload: { ...upload, y: Infinity } })).toBe(false);
  expect(validOptions({ upload: { ...upload, uri: 'file:///data/Documents/wheel-photos/rim-123.png' } })).toBe(true);
  for (const uri of ['https://example.org/rim.png', 'blob:123', 'file:///data/other.png', 'data:image/png;base64,x']) {
    expect(validOptions({ upload: { ...upload, uri } })).toBe(false);
  }
});

it('projects one upload on both rims at different angles, shading transparent gaps over the old spokes', () => {
  const source = product(0, 0);
  const face = cutout(source, locateWheel(source)!);
  const near = { centerX: 70.5, centerY: 75.5, pixelsPerInch: 5, widthRatio: 0.7, lipRatio: 0.7, shear: 0.25 };
  const far = { ...near, centerX: 180.5, pixelsPerInch: 3, widthRatio: 0.5, shear: -0.2 };
  const width = 240, height = 150, original = { width, height, data: new Uint8ClampedArray(width * height * 4).fill(255) };
  const photo = { uri: 'a', fittedTireSize: '225/45R17', createdAt: '',
    calibration: { ...near, imageWidth: width, imageHeight: height, secondWheel: far } };
  const result = composeRaster(original, photo, photo.fittedTireSize, { face });
  const at = (x: number, y: number) => result.data[4 * (x + y * width)];
  for (const [x, y] of [[70, 75], [180, 75], [75, 95], [177, 90]]) {
    expect(at(x, y)).toBeGreaterThan(160);
    expect(at(x, y)).toBeLessThan(230);
  }
  expect(at(88, 94)).toBeLessThan(75);
  expect(at(197, 75)).toBe(255);
  expect(at(70, 125)).toBe(255);
  expect(original.data.every(n => n === 255)).toBe(true);
});
