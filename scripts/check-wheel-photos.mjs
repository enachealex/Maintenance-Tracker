// Run with Node 22.18+ and the original JPEGs in a local folder.
// No network requests, uploads or photo files in the application bundle.
import { deepStrictEqual } from 'node:assert';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import jpeg from 'jpeg-js';
import { findWheelRings } from '../src/core/fitment/rings.ts';
import { encode } from 'fast-png';
import { averagePixels } from '../src/features/wheels/analysisPixels.ts';
import { decodeAnalysisPng } from '../src/features/wheels/pngPixels.ts';
import { photos, compare } from './wheel-references.mjs';

const dir = process.argv[2];
if (!dir) throw new Error('Usage: node scripts/check-wheel-photos.mjs <photo-directory>');

// For repeatability use a box average even on full-resolution files.
const cases = photos.map(([id, , expected]) => {
  const original = jpeg.decode(readFileSync(join(dir, id + '.jpg')), { useTArray: true });
  const image = averagePixels(original, 480);
  // Exercise the phone's lossless intermediate independently of platform resizing.
  const copy = decodeAnalysisPng(encode(image));
  deepStrictEqual(new Uint8Array(copy.data), new Uint8Array(image.data), id + ' PNG round trip');
  return { id, image, expected };
});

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
    if (result.missed) {
      console.error(`${id} missed reference wheel indices ${result.missingIndices.join(', ')}`);
      process.exitCode = 1;
    }
  }
  console.log(`Lip hint ${hint ?? 'none'} — ${matched} aligned, ${missed} missed, ${errors} incorrect`);
  if (errors || missed || matched < 74) process.exitCode = 1;
}
