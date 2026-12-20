import type { ImageDataLike } from './detect';
import type { DetectedWheel } from './rings';
import { fitEllipse, capRadius, fitsInImage, projectedTire, sample, variation, rays } from './ringGeometry.ts';
import type { Plane } from './ringGeometry.ts';

// On a wheel with painted spokes and a black outer lip, the strongest
// luminance ring can be the inner edge of the spokes. Seek matching paint
// on two hubs, including a foreshortened far wheel above the image midline.
export function coloredPair({ data, width, height }: ImageDataLike, image: Plane): DetectedWheel[] {
  const mask = new Uint8Array(width * height);
  const queue = new Int32Array(mask.length);
  for (let i = Math.floor(height * 0.22) * width; i < mask.length; i++) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    if (max - min > 32 && max > 86 && max < 245 && min < max * 0.72) mask[i] = 1;
  }
  const wheels: { wheel: DetectedWheel; hue: number }[] = [];
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start]) continue;
    let count = 1, sumY = 0, sumX = 0, xy = 0, yy = 0, red = 0, blue = 0;
    let top = height, bottom = 0;
    mask[start] = 0;
    queue[0] = start;
    for (let j = 0; j < count; j++) {
      const i = queue[j], x = i % width, y = Math.floor(i / width);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      sumY += y;
      sumX += x;
      xy += x * y;
      yy += y * y;
      red += data[i * 4] - data[i * 4 + 1];
      blue += data[i * 4 + 2] - data[i * 4 + 1];
      for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) {
        const k = i + v * width + u;
        if (!mask[k] || x + u < 0 || x + u >= width) continue;
        mask[k] = 0;
        queue[count++] = k;
      }
    }
    const span = bottom - top + 1;
    if (count < 45 || span < 17 || span > height * 0.5 || count < span * span * 0.1) continue;
    const shear = (xy - sumX * sumY / count) / (yy - sumY * sumY / count);
    if (Math.abs(shear) > 0.42) continue;
    const y = (top + bottom + 1) / 2;
    let left = width, right = 0;
    for (let j = 0; j < count; j++) {
      const u = queue[j] % width - shear * (Math.floor(queue[j] / width) + 0.5 - y);
      left = Math.min(left, u);
      right = Math.max(right, u + 1);
    }
    const w = right - left;
    const density = count / (w * span);
    if (density < 0.15 || density > 0.56 || w < span * 0.32 || w > span * 1.05) continue;
    // Allow for an unpainted outer lip. Foreshortening hides some of
    // the spokes on the recessed side of a narrow rim.
    const ry = span * 0.52 + 3.65;
    const rx = Math.min(ry, w * 0.54 + 2);
    const seed = { x: (left + right) / 2, y, rx, ry, shear, score: 0 };
    let e = fitEllipse(image, seed, (p, f) => {
      if (!fitsInImage(p, f, 2) || Math.abs(f.ry / ry - 1) > 0.07 ||
          Math.abs(f.rx / rx - 1) > 0.15 || Math.abs(f.shear - shear) > 0.14) return -1;
      let score = 0;
      for (const ray of rays) {
        const inner = sample(p, f, ray, f.ry - 1);
        const outer = sample(p, f, ray, f.ry + 1);
        score += Math.min(1, (outer - inner) / 30) + Math.min(1, (85 - inner) / 55);
      }
      return score / rays.length + (rx < ry * 0.7 ? projectedTire(p, f, 0.58).score : 0) - 0.55 * Math.hypot((f.x - seed.x) / rx, (f.y - seed.y) / ry);
    }, [0.08, 0.05, 0.035, 0.02, 0.013], 1);
    // A narrow wheel often has a bright machined ring just beyond its
    // dark border. Follow a peak between darker bands, then include half
    // the band thickness when projecting the replacement wheel.
    if (e.rx < 0.7 * e.ry) {
      const lip = fitEllipse(image, { ...e, y, ry, rx }, (p, f) => {
        if (!fitsInImage(p, f, 3) || Math.abs(f.ry / ry - 1) > 0.08 ||
            f.rx < rx * 0.95 || f.rx > rx * 1.14 || Math.abs(f.shear - shear) > 0.18) return -1;
        let score = 0;
        for (const ray of rays) {
          const inner = sample(p, f, ray, f.ry * 0.83);
          const outer = sample(p, f, ray, f.ry * 1.15);
          const contrast = sample(p, f, ray, f.ry) - (outer + inner) / 2;
          score += Math.min(1, Math.max(0, contrast / 74));
        }
        return score / rays.length - 0.45 * Math.abs(f.ry / ry - 1) - 0.45 * Math.abs(f.y - y) / ry;
      }, [0.07, 0.05, 0.04, 0.03, 0.02], 1);
      if (lip.score > 0.23) e = { ...lip, ry: lip.ry + 0.8, rx: lip.rx + 0.4 };
    }
    if (!fitsInImage(image, e, 3) || y < height * 0.28 || variation(image, e, 0.62) < 0.17) continue;
    const dark = rays.filter(v => sample(image, e, v, e.ry * 1.1) < 152).length;
    if (dark < 0.76 * rays.length) continue;
    const tire = projectedTire(image, e, 0.58);
    if (tire.score > 0.25 && tire.r > ry * 1.46) {
      wheels.push({ wheel: { ...tire, hubRadius: capRadius(image, e) }, hue: Math.atan2(blue, red) });
    }
  }
  wheels.sort((a, b) => b.wheel.r - a.wheel.r);
  for (const { wheel: a, hue } of wheels) {
    if (a.r < Math.max(width, height) * 0.075 || a.y < height * 0.45) continue;
    for (const { wheel: b, hue: other } of wheels) {
      if (b.r > a.r || b.r < a.r * 0.45 || Math.abs(a.x - b.x) < a.r * 2.5 ||
          Math.abs(a.y - b.y) > a.r * 1.9 || Math.cos(other - hue) < 0.94 ||
          Math.abs(a.rimRadius / a.r - b.rimRadius / b.r) > 0.1 ||
          Math.abs(a.widthRatio * b.r / a.r - b.widthRatio) > 0.24) continue;
      return [a, b];
    }
  }
  return [];
}
