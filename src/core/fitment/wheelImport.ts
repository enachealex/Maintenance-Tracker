import type { WheelUpload } from '../types';
import type { Raster } from './remap';
import { fitEllipse, rays } from './ringGeometry';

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

/** One front-facing product, possibly off-center or slightly elliptical. */
export function locateWheel(source: Raster): Crop | null {
  const { width, height, data } = source;
  const distance = backdrop(source);
  const columns = new Uint16Array(width), rows = new Uint16Array(height);
  const pixels = new Uint8Array(width * height);
  let count = 0;
  for (let j = 0; j < pixels.length; j++) {
    const i = 4 * j;
    if (data[i + 3] < 100 || (distance && distance(i) < 36)) continue;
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
    ry: round ? radius : v.radius, shear: 0, score: 0 };
  const ellipse = fitEllipse({ pixels, width, height }, seed, (_, e, span) => {
    if (e.shear || e.rx < seed.rx * 0.72 || e.ry < seed.ry * 0.72 || e.x < 0 || e.x > width ||
        e.y < 0 || e.y > height || e.rx > width * 0.55 || e.ry > height * 0.55) return -1;
    let score = 0;
    for (const ray of rays) {
      const at = (offset: number) => {
        const x = Math.floor(e.x + ray.x * (e.rx + offset)), y = Math.floor(e.y + ray.y * (e.ry + offset));
        return x >= 0 && x < width && y >= 0 && y < height ? pixels[y * width + x] : 0;
      };
      score += at(-span) - at(span);
    }
    return score;
  }, [0.06, 0.035, 0.02, 0.01, 0.005], 1);
  const face = ellipse.score >= rays.length * 0.48 ? ellipse : seed;
  return { x: face.x / width, y: face.y / height, rx: face.rx / width, ry: face.ry / height, cleanup: true };
}

/** Preserve highlights and small hardware while clearing areas of backdrop
 * between spokes. Work on a bounded square, never the full camera image. */
export function cutout(source: Raster, crop: Crop): Raster {
  const { width, height, data } = source;
  const distance = crop.cleanup && backdrop(source);
  const size = Math.min(512, Math.max(1, Math.ceil(2 * Math.max(crop.rx * width, crop.ry * height))));
  const pixels = new Uint8ClampedArray(size * size * 4);
  for (let j = 0; j < size * size; j++) {
    const u = 2 * ((j % size) + 0.5) / size - 1, v = 2 * (Math.floor(j / size) + 0.5) / size - 1;
    const r2 = u * u + v * v;
    if (r2 > 1) continue;
    const x = Math.floor((crop.x + u * crop.rx) * width);
    const y = Math.floor((crop.y + v * crop.ry) * height);
    if (x < 0 || x >= width || y < 0 || y >= height) continue;
    const i = 4 * (y * width + x);
    let alpha = data[i + 3];
    if (distance && r2 > 0.06 && (r2 < 0.77 || r2 > 0.97) && distance(i) < 40) {
      // A narrow chrome reflection has unlike neighbors on either side.
      const step = Math.max(1, Math.round(Math.min(crop.rx * width, crop.ry * height) * 0.009));
      const neighbors = [i - step * 4, i + step * 4, i - step * width * 4, i + step * width * 4];
      if (r2 > 0.97 || neighbors.filter(k => distance(k) < 36).length >= 3) {
        alpha *= Math.max(0, (distance(i) - 14) / 26);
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
  const barrel = r < 0.68 ? 52 - 15 * y + 4 * Math.cos(120 * r) : 21 - 7 * y;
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
