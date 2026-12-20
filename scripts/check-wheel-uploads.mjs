// Use the 720 px PNGs described in wheel-photos.md. No network access.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodeAnalysisPng } from '../src/features/wheels/pngPixels.ts';
import { cutout, locateWheel } from '../src/core/fitment/wheelImport.ts';

// Approximate crop center, radii, angle in degrees, hub center and minimum
// gap coverage. Positions and lengths use percentages of each image axis.
const cases = [
  ['BK-131', 50, 50, 42, 42, 0, 50, 50, 55],
  ['BK-132', 58, 51, 36, 41, 0, 54, 51, 30],
  ['SP-143', 51, 50, 42, 43, 0, 51, 50, 55],
  ['SP-144', 56, 51, 36, 40, 0, 53, 51, 30],
  ['SBC-125', 49, 52, 42, 42, 0, 49, 52, 55],
  ['SBC-126', 56, 52, 36, 41, 0, 53, 52, 30],
  ['dirty1', 58, 52, 38, 41, 0, 55, 52, 5],
  ['dirty2', 30, 52, 23, 41, 0, 36, 52, 0],
  ['dirty3', 42, 31, 17, 40, 72, 44, 38, 0],
  ['method', 47, 55, 20, 28, 0, 48, 55, 0],
  ['method1', 52, 51, 35, 47, 0, 52, 51, 8],
  ['method2', 50, 50, 34, 46, 0, 50, 50, 15],
  ['method3', 58, 51, 29, 46, 0, 56, 51, 1],
  ['vision1', 57, 50, 39, 43, 0, 57, 50, 10],
  ['vision2', 60, 46, 32, 43, -27, 60, 46, 3],
  ['vision3', 50, 50, 45, 45, 0, 50, 50, 20],
];

const dir = process.argv[2];
if (!dir) throw new Error('Usage: node scripts/check-wheel-uploads.mjs <photo-directory>');
let passed = 0;
for (const [name, x, y, rx, ry, angle, hubX, hubY, minimum] of cases) {
  const source = decodeAnalysisPng(readFileSync(join(dir, name + '.png')));
  const crop = locateWheel(source);
  if (!crop) {
    console.error(name, 'missing face');
    continue;
  }
  const tilt = crop.angle ?? 0, shift = (crop.shift ?? 0) * crop.rx;
  const centerX = crop.x + Math.cos(tilt) * shift;
  const centerY = crop.y + Math.sin(tilt) * shift * source.width / source.height;
  const errors = [];
  if (Math.hypot(x - crop.x * 100, y - crop.y * 100) > 3) errors.push('lip center');
  if (Math.max(Math.abs(rx - crop.rx * 100), Math.abs(ry - crop.ry * 100)) > 3) errors.push('lip size');
  if (Math.abs(Math.sin(tilt - angle * Math.PI / 180)) > 0.12) errors.push('angle');
  if (Math.hypot(hubX - centerX * 100, hubY - centerY * 100) > 4) errors.push('hub');
  const { data, width } = cutout(source, crop);
  let pixels = 0, gaps = 0;
  for (let i = 0; i < width * width; i++) {
    const u = (i % width + 0.5) / width - 0.5, v = (Math.floor(i / width) + 0.5) / width - 0.5;
    if (u * u + v * v >= 0.37 ** 2) continue;
    pixels++;
    if (data[i * 4 + 3] < 50) gaps++;
  }
  if (100 * gaps < pixels * minimum || gaps > pixels * 0.75) errors.push('spoke gaps');
  if (errors.length) console.error(name, errors.join(', '));
  else passed++;
}
console.log(`${passed}/${cases.length} wheel upload checks passed`);
if (passed !== cases.length) process.exitCode = 1;
