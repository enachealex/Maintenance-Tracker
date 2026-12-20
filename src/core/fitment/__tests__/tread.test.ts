import { composeRaster } from '../../../features/wheels/preview';
import { placement } from '../../../features/wheels/calibration';
import { parseTireSize } from '../size';
import { recoverTread } from '../tireEdge';

const fittedTireSize = '285/75R18';
const fitted = parseTireSize(fittedTireSize)!;
const width = 301, height = 301;
const guide = { x: 150.5, y: 150.5, width: 0.8, r: 80, lip: 0.6, shear: 0.1 };
const hit = { x: guide.x, y: guide.y, widthRatio: guide.width, shear: guide.shear, r: 59, rimRadius: 48, score: 1 };
const photo = (r = 80) => ({
  fittedTireSize, uri: 'local', createdAt: '',
  calibration: { imageWidth: width, imageHeight: height, ...placement({ ...guide, r, lip: 48 / r }, fitted) },
});

function tire(extra = 0, aspect = guide.width) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    const y = Math.floor(i / 4 / width) - 150;
    const x = (i / 4) % width - 150 - guide.shear * y;
    const d = Math.hypot(x / aspect, y);
    const depth = x > 0 ? Math.max(0, x - extra) : x;
    const inside = Math.hypot(depth / aspect, y) <= guide.r;
    const metal = d < 48 ? 110 + (i / 4) % 91 : 0;
    const color = metal || (inside ? d > 72 ? 23 : 48 : 234);
    data.set([color, color, color, 255], i);
  }
  return { width, height, data };
}

const at = (raster: ReturnType<typeof tire>, x: number, y: number) => raster.data[4 * (y * width + x)];

it('finds the road boundary outside a false beadlock guide and ignores a straight road shadow', () => {
  const image = tire();
  expect(Math.abs(recoverTread(image, hit).r - 80)).toBeLessThan(2);
  for (let i = 0; i < height; i++) image.data.fill(i < 230 ? 40 : 224, 4 * i * width, 4 * (i + 1) * width);
  expect(recoverTread(image, hit)).toBe(hit);
});

it.each([59, 80])('resizes actual tread above, below and behind the rim for a saved %i px guide', radius => {
  const source = tire(20);
  const larger = composeRaster(source, photo(radius), '405/75R18');
  const smaller = composeRaster(source, photo(radius), '245/60R18');
  for (const dy of [-90, 90]) {
    const x = 150 + dy * guide.shear;
    expect(at(source, x, 150 + dy)).toBe(234);
    expect(at(larger, x, 150 + dy)).toBeLessThan(60);
  }
  expect(at(source, 242, 150)).toBe(234);
  expect(at(larger, 242, 150)).toBeLessThan(60);
  expect(at(source, 158, 226)).toBe(23);
  expect(at(smaller, 158, 226)).toBeGreaterThan(200);
  expect(at(smaller, 232, 150)).toBeGreaterThan(200);
  // A high-contrast pattern on the lip would expose even a subpixel warp.
  for (const out of [larger, smaller]) {
    let changes = 0;
    for (let y = -48; y <= 48; y++) for (let x = -48; x <= 48; x++) {
      if (Math.hypot((x - guide.shear * y) / guide.width, y) > 48) continue;
      if (at(out, 150 + x, 150 + y) !== at(source, 150 + x, 150 + y)) changes++;
    }
    expect(changes).toBe(0);
    expect(at(out, 10, 150)).toBe(234);
  }
});

it.each([
  ['35x11.50R18', '35x14.50R18', '35x9.50R18'],
  ['285/75R18', '355/60R18', '255/85R18'],
])('changes the visible tread span separately from the rim and height of %s', (base, wide, narrow) => {
  const source = tire(24);
  const setup = { ...photo(), fittedTireSize: base, calibration: {
    ...photo().calibration, ...placement(guide, parseTireSize(base)!), treadChecked: true,
  } };
  const tread = (image: ReturnType<typeof tire>) =>
    Array.from({ length: 65 }, (_, i) => 200 + i).filter(x => at(image, x, 150) < 35);
  const original = tread(source);
  const wider = composeRaster(source, setup, wide);
  const narrower = composeRaster(source, setup, narrow);
  expect(tread(wider).length).toBeGreaterThan(original.length + 4);
  expect(tread(wider)[0]).toBeLessThan(original[0]);
  expect(tread(wider).at(-1)!).toBeGreaterThan(original.at(-1)!);
  expect(tread(narrower).length).toBeLessThan(original.length - 1);
  for (const image of [wider, narrower]) {
    for (let x = 112; x <= 188; x++) expect(at(image, x, 150)).toBe(at(source, x, 150));
    expect(at(image, 265, 150)).toBe(234);
  }
});

it('uses a visible tread edge even when a tilted rim measures as wide as it is tall', () => {
  const source = tire(14, 1);
  const base = '35x11.50R18';
  const setup = { ...photo(), fittedTireSize: base, calibration: {
    ...photo().calibration, ...placement({ ...guide, width: 1 }, parseTireSize(base)!), treadChecked: true,
  } };
  const wider = composeRaster(source, setup, '35x14.50R18');
  expect(at(source, 246, 150)).toBe(234);
  expect(at(wider, 246, 150)).toBeLessThan(35);
  expect(at(wider, 198, 150)).toBe(at(source, 198, 150));
});

it('respects explicitly confirmed guides and leaves the original unchanged', () => {
  const source = tire();
  const confirmed = photo(59);
  const result = composeRaster(source, { ...confirmed, calibration: { ...confirmed.calibration, treadChecked: true } }, '405/75R18');
  expect(at(result, 159, 240)).toBe(234);
  expect(composeRaster(source, photo(59), fittedTireSize).data.every((n, i) => n === source.data[i])).toBe(true);
});
