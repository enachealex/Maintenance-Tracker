// Run with Node 22.18+ and the original JPEGs in a local folder.
// No network requests, uploads or photo files in the application bundle.
import { deepStrictEqual } from 'node:assert';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import jpeg from 'jpeg-js';
import { findWheelRings } from '../src/core/fitment/rings.ts';
import { averagePixels } from '../src/features/wheels/pixels.web.ts';
import { photos, compare } from './wheel-references.mjs';

const dir = process.argv[2];
if (!dir) throw new Error('Usage: node scripts/check-wheel-photos.mjs <photo-directory>');

// For repeatability use a box average even on full-resolution files.
const cases = photos.map(([id, , expected]) => {
  const original = jpeg.decode(readFileSync(join(dir, id + '.jpg')), { useTArray: true });
  return { id, image: averagePixels(original, 480), expected };
});

// Protect the original side views plus dark and steeply angled pairs.
const requiredPairs = new Set([
  'corolla', 'bmw', 'pickup', 'wrangler', '000283', '004512', '012247', '002912', '013803',
]);

const measured = new Map();
for (const hint of [undefined, 0.6, 0.7, 0.8]) {
  let matched = 0, missed = 0, errors = 0;
  for (const { id, image, expected } of cases) {
    const hits = findWheelRings(image, hint);
    const geometry = hits.map(w => [w.x, w.y, w.rimRadius, w.widthRatio, w.shear, w.hubRadius]);
    if (hint === undefined) measured.set(id, geometry);
    else deepStrictEqual(geometry, measured.get(id), `${id} changed hub or rim with size hint ${hint}`);
    const result = compare(expected, hits);
    matched += result.matched;
    missed += result.missed;
    errors += result.errors.length;
    if (hint === undefined || result.errors.length) {
      console.log(id, `${result.matched}/${expected.length}`, ...result.errors);
    }
    if (requiredPairs.has(id) && result.matched < 2) {
      console.error(`${id} needs both wheels aligned`);
      process.exitCode = 1;
    }
  }
  console.log(`Lip hint ${hint ?? 'none'} — ${matched} aligned, ${missed} missed, ${errors} incorrect`);
  if (errors || matched < 53) process.exitCode = 1;
}
