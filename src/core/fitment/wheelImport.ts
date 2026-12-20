import type { WheelUpload } from '../types';
import type { Raster } from './remap';
import { hardware, hubShift, productFace } from './productFace.ts';

type Crop = Omit<WheelUpload, 'uri'>;

// Infer a solid studio backdrop from the whole border. A transparent PNG
// already carries the mask, so never key out a color in that case.
function backdrop({ width, height, data }: Raster) {
  const border: number[] = [];
  for (let x = 0; x < width; x++) border.push(x * 4, ((height - 1) * width + x) * 4);
  for (let y = 1; y < height - 1; y++) border.push(y * width * 4, ((y + 1) * width - 1) * 4);
  if (border.filter(i => data[i + 3] < 128).length > border.length / 3) return null;
  const rgb = [0, 1, 2].map(c => border.map(i => data[i + c]).sort((a, b) => a - b)[border.length >> 1]);
  const distance = (i: number) => Math.max(Math.abs(data[i] - rgb[0]),
    Math.abs(data[i + 1] - rgb[1]), Math.abs(data[i + 2] - rgb[2]));
  return border.filter(i => distance(i) < 22).length >= border.length * 0.65 ? distance : undefined;
}

function extent(profile: Uint16Array) {
  // Ignore isolated text, compression noise and faint drop shadows.
  const threshold = Math.max(3, Math.max(...profile) * 0.13);
  const start = profile.findIndex(n => n >= threshold);
  let end = profile.length;
  while (end > 0 && profile[end - 1] < threshold) end--;
  return { center: (start + end) / 2, radius: (end - start) / 2 };
}

/** Fit the visible face separately from the wheel barrel and studio shadow. */
export function locateWheel(source: Raster): Crop | null {
  const { width, height, data } = source;
  const distance = backdrop(source);
  const columns = new Uint16Array(width), rows = new Uint16Array(height);
  const pixels = new Uint8Array(width * height);
  const light = new Uint8Array(width * height);
  let count = 0;
  for (let j = 0; j < pixels.length; j++) {
    const i = 4 * j;
    const alpha = data[i + 3] / 255;
    light[j] = (data[i] + data[i + 1] * 2 + data[i + 2]) * 0.25 * alpha + 255 * (1 - alpha);
    if (alpha < 0.7 || (distance && distance(i) < 20)) continue;
    pixels[j] = 1;
    columns[j % width]++;
    rows[Math.floor(j / width)]++;
    count++;
  }
  if (count < 256) return null;
  const h = extent(columns), v = extent(rows);
  const radius = Math.min(h.radius, v.radius);
  if (radius < 12) return null;
  // With a busy backdrop use a centered circular crop that can be adjusted.
  const round = distance === undefined || radius * 1.45 < Math.max(h.radius, v.radius);
  const seed = { x: h.center, y: v.center, rx: round ? radius : h.radius,
    ry: round ? radius : v.radius, angle: 0 };
  const fit = productFace(width, height, pixels, light, seed);
  const face = fit.score > 2.14 ? fit : hardware(light, width, height) ?? seed;
  const angle = Math.abs(face.angle) < 0.15 || Math.abs(face.rx - face.ry) < face.ry * 0.07 ? 0 : face.angle;
  const shift = face.rx / face.ry < 0.95 ? hubShift(light, width, { ...face, angle }) : 0;
  return { x: face.x / width, y: face.y / height, rx: face.rx / width, ry: face.ry / height,
    angle, shift, cleanup: true };
}

/** Preserve highlights and small hardware while clearing areas of backdrop
 * between spokes. Work on a bounded square, never the full camera image. */
export function cutout(source: Raster, crop: Crop): Raster {
  const { width, height, data } = source;
  const distance = crop.cleanup && backdrop(source);
  const size = Math.min(512, Math.max(1, Math.ceil(2 * Math.max(crop.rx * width, crop.ry * height))));
  const pixels = new Uint8ClampedArray(size * size * 4);
  const c = Math.cos(crop.angle ?? 0), s = Math.sin(crop.angle ?? 0);
  for (let j = 0; j < size * size; j++) {
    const u = 2 * ((j % size) + 0.5) / size - 1, v = 2 * (Math.floor(j / size) + 0.5) / size - 1;
    const r2 = u * u + v * v;
    if (r2 > 1) continue;
    // Recessed hubs sit off-center in oblique photos. Recentre the cap
    // while keeping the outer fasteners and machined lip concentric.
    const falloff = Math.min(1, Math.max(0, (0.87 - Math.sqrt(r2)) / 0.56));
    const localX = u + (crop.shift ?? 0) * falloff;
    const x = Math.floor((crop.x + c * localX * crop.rx) * width - s * v * crop.ry * height);
    const y = Math.floor((crop.y + c * v * crop.ry) * height + s * localX * crop.rx * width);
    if (x < 0 || x >= width || y < 0 || y >= height) continue;
    const i = 4 * (y * width + x);
    let alpha = data[i + 3];
    if (distance) {
      // Clear the center bore and lug holes too. Only remove a matching
      // color if there is a patch of background next to it. Check neighboring
      // background at the source resolution to suppress white JPEG fringes.
      const gap = distance(i);
      const step = Math.max(1, Math.round(size / 210));
      let clear = 0;
      if (gap < 155) {
        if (x >= step && distance(i - step * 4) < 13) clear++;
        if (x + step < width && distance(i + step * 4) < 13) clear++;
        if (y >= step && distance(i - step * width * 4) < 13) clear++;
        if (y + step < height && distance(i + step * width * 4) < 13) clear++;
      }
      if (clear >= 1 || (r2 > 0.96 && gap < 42)) {
        alpha *= Math.max(0, Math.min(1, (gap - 55) / 110));
      }
    }
    pixels[j * 4] = data[i];
    pixels[j * 4 + 1] = data[i + 1];
    pixels[j * 4 + 2] = data[i + 2];
    pixels[j * 4 + 3] = alpha;
  }
  return { width: size, height: size, data: pixels };
}

/** Composite holes over a shaded barrel, never the vehicle's old spokes. */
export function applyCutout(out: Uint8ClampedArray, i: number, face: Raster,
  x: number, y: number, r: number, feather: number) {
  const size = face.width;
  const u = (x + 1) * size / 2, v = (y + 1) * size / 2;
  const step = Math.max(0.5, feather * size / 8);
  const rotor = 46 - 15 * y + 5 * Math.cos(120 * r);
  const barrel = r < 0.28 ? 30 - 14 * y : r < 0.68 ? rotor * (1 - 0.28 * Math.cos(4 * x)) : 18 - 8 * y;
  const coverage = Math.min(1, (1 - r) / feather);
  let red = 0, green = 0, blue = 0;
  for (let j = 0; j < 4; j++) {
    const a = Math.floor(u + (j & 1 ? step : -step)), b = Math.floor(v + (j & 2 ? step : -step));
    const k = (a + b * size) * 4;
    const alpha = a < 0 || b < 0 || a >= size || b >= size ? 0 : face.data[k + 3] / 255;
    const shade = barrel * (1 - alpha);
    red += shade + (alpha ? alpha * face.data[k] : 0);
    green += shade + (alpha ? alpha * face.data[k + 1] : 0);
    blue += shade + (alpha ? alpha * face.data[k + 2] : 0);
  }
  const light = (0.91 - 0.08 * y - 0.08 * r ** 6) / 4;
  out[i] += (red * light - out[i]) * coverage;
  out[i + 1] += (green * light - out[i + 1]) * coverage;
  out[i + 2] += (blue * light - out[i + 2]) * coverage;
}
