import type { ImageDataLike } from './detect';
import type { DetectedWheel } from './rings';

/**
 * A beadlock or a second ring of hardware can look like the entire tire.
 * Check for a separate, sustained rubber-to-ground transition across the
 * lower arc. A single bright spoke, shadow or patch of road isn't enough.
 * Never propose a new wheel or move a hub based on these samples.
 */
export function recoverTread(image: ImageDataLike, wheel: DetectedWheel): DetectedWheel {
  const { x, y, r, rimRadius, widthRatio, shear = 0 } = wheel;
  if (r < 16 || rimRadius / r < 0.69 || widthRatio < 0.43 ||
      r > Math.min(image.width, image.height) / 2) return wheel;
  const hits: number[] = [], flanks: number[] = [];
  const band = Math.max(1.5, r * 0.055);
  for (let i = -30; i <= 30; i++) {
    const a = i * Math.PI / 90;
    const vy = Math.cos(a), vx = widthRatio * Math.sin(a) + shear * vy;
    const luma = (d: number) => {
      const u = Math.floor(x + d * vx), v = Math.floor(y + d * vy);
      if (u < 0 || u >= image.width || v < 0 || v >= image.height) return NaN;
      const k = (u + v * image.width) * 4;
      return (image.data[k] + 2 * image.data[k + 1] + image.data[k + 2]) / 4;
    };
    let best = 36, edge = 0;
    for (let d = r * 0.9; d <= r * 1.72; d += Math.max(0.75, r / 90)) {
      const inside = Math.max(luma(d - band), luma(d - 2 * band));
      const outside = Math.min(luma(d + band), luma(d + 2 * band), luma(d + 3 * band));
      const score = outside - inside + 0.4 * (luma(d + band / 2) - luma(d - band / 2));
      if (inside < 93 && outside > 85 && score > best) {
        best = score;
        edge = d;
      }
    }
    if (edge) {
      hits.push(edge);
      if (Math.abs(i) >= 20) flanks.push(edge);
    }
  }
  if (hits.length < 22) return wheel;
  hits.sort((a, b) => a - b);
  const radius = hits[Math.floor(hits.length / 2)];
  // A straight cast shadow may look like a larger tire directly below
  // the hub. The edge must also curve up along at least one flank.
  if (flanks.filter(d => Math.abs(d - radius) < 0.09 * radius).length < 6 ||
      radius < 1.16 * r || radius > 1.65 * r ||
      hits.filter(d => Math.abs(d - radius) < 0.105 * radius).length < Math.max(20, hits.length * 0.7)) return wheel;
  return { ...wheel, r: radius };
}
