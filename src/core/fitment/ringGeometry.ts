export type Plane = { width: number; height: number; pixels: Uint8Array };
export type Point = { x: number; y: number };
export const RAYS = 48;
export const rays = Array.from({ length: RAYS }, (_, i) => {
  const angle = (i + 0.5) * Math.PI * 2 / RAYS;
  return { x: Math.cos(angle), y: Math.sin(angle) };
});

export type Ellipse = Point & { rx: number; ry: number; shear: number };
export type Rim = Ellipse & { score: number };

// Tighten the sampling band as the fit improves. A lip has to separate
// metal and rubber in many directions, even between the spokes.
export function fitEllipse(
  image: Plane, seed: Rim, scoreAt: (image: Plane, e: Ellipse, span: number) => number, steps: number[],
  minSpan: number, scale = 1.4,
): Rim {
  let best = seed;
  for (const factor of steps) {
    const step = Math.max(0.35, seed.ry * factor);
    const span = Math.max(minSpan, step * scale);
    best = { ...best, score: scoreAt(image, best, span) };
    const test = (e: Ellipse) => {
      const score = scoreAt(image, e, span);
      if (score > best.score) best = { ...e, score };
    };
    const center = best;
    for (const dx of [-step, 0, step]) {
      for (const dy of [-step, 0, step]) test({ ...center, x: center.x + dx, y: center.y + dy });
    }
    const horizontal = best;
    for (const dx of [-step, 0, step]) {
      for (const dr of [-step, step]) test({ ...horizontal, x: horizontal.x + dx, rx: horizontal.rx + dr });
    }
    const vertical = best;
    for (const dy of [-step, 0, step]) {
      for (const dr of [-step, step]) test({ ...vertical, y: vertical.y + dy, ry: vertical.ry + dr });
    }
    const aligned = best;
    for (const shift of [-step, step]) test({ ...aligned, shear: aligned.shear + shift / aligned.ry });
  }
  return best;
}

export function sample(image: Plane, e: Ellipse, ray: Point, r: number) {
  const dy = ray.y * r;
  const dx = ray.x * r * e.rx / e.ry + e.shear * dy;
  return image.pixels[((e.y + dy) | 0) * image.width + ((e.x + dx) | 0)];
}

export function capRadius(image: Plane, e: Ellipse) {
  let cap: number | undefined, best = 0.46;
  for (let r = Math.max(2, Math.round(e.ry * 0.08)); r <= e.ry * 0.29; r++) {
    let rise = 0, fall = 0;
    for (const ray of rays) {
      const diff = sample(image, e, ray, r - 1) - sample(image, e, ray, r + 1);
      if (diff > 0) rise += Math.min(1, diff / 35);
      else fall += Math.min(1, -diff / 35);
    }
    const score = Math.max(rise, fall) / RAYS;
    if (score > best) {
      cap = r;
      best = score;
    }
  }
  return cap;
}

export function distinctRims(seeds: Rim[], limit: number, dx: number, dy: number, ratio: number) {
  seeds.sort((a, b) => b.score - a.score);
  const selected: Rim[] = [];
  for (const p of seeds) {
    const distinct = selected.every(q =>
      Math.abs(q.x - p.x) > Math.max(p.rx, q.rx) * dx ||
      Math.abs(q.y - p.y) > Math.max(p.ry, q.ry) * dy ||
      Math.min(p.ry, q.ry) < Math.max(p.ry, q.ry) * ratio);
    if (distinct) selected.push(p);
    if (selected.length === limit) break;
  }
  return selected;
}

export function fitsInImage(image: Plane, e: Ellipse, margin: number) {
  const { x, y, rx, ry, shear } = e;
  if (rx < Math.max(3, ry * 0.14) || rx > ry * 1.06 || ry < 6 || Math.abs(shear) > 0.5) return false;
  return Math.min(x, image.width - x) > Math.hypot(rx, shear * ry) * (1 + margin / ry) &&
    Math.min(y, image.height - y) > ry + margin;
}

export function lipEdge(image: Plane, e: Ellipse, gap: number) {
  if (!fitsInImage(image, e, gap)) return 0;
  let sum = 0;
  for (const ray of rays) {
    const near = sample(image, e, ray, e.ry - gap);
    const mid = sample(image, e, ray, e.ry - 0.45);
    const far = sample(image, e, ray, e.ry + gap);
    const contrast = (Math.max(near, mid) - far) / (0.42 * far + 14);
    sum += Math.max(-0.6, Math.min(1, contrast)) - Math.max(0, far - 95) / 250;
  }
  return sum / RAYS;
}

// In oblique views the tread extends beside the rim. Put more weight on
// the contact patch and check the rubber away from the metal highlight.
export function projectedTire(image: Plane, e: Ellipse, ratio = 0.76) {
  const { x, y, rx, ry, shear } = e;
  const widthRatio = rx / ry;
  const room = Math.min(y, image.height - y, Math.min(x, image.width - x) / Math.hypot(widthRatio, shear));
  const limit = Math.min(ry * 1.8, room - 1.6);
  let score = 0, radius = 0;
  for (let r = Math.ceil(Math.max(ry * 1.11, ry + 3)); r <= limit; r++) {
    let ground = 0, inside = 0, edge = 0, bright = 0;
    for (const ray of rays) {
      const inner = sample(image, e, ray, r - 1.5);
      const outer = sample(image, e, ray, r + 1.5);
      const mid = sample(image, e, ray, ry + (r - ry) * 0.7);
      const diff = outer - inner;
      const contrast = Math.min(1, Math.max(0, (Math.abs(diff) - 3) / 20));
      edge += contrast * (ray.y > 0 ? 1 : 0.4);
      if (ray.y > 0.91 && diff > 0) ground += contrast;
      if (mid > 130) bright++;
      inside += mid;
    }
    if (bright > RAYS * 0.33) continue;
    const angular = (edge + ground * 3) / RAYS * (1 - inside / RAYS / 200);
    const evidence = angular * (1 - Math.min(0.6, Math.abs(ry / r - ratio) * 3.5));
    if (evidence > score) {
      radius = r;
      score = evidence;
    }
  }
  return { x, y, widthRatio, shear, r: radius, rimRadius: Math.round(ry), score };
}

// Relative variation along a ring. The spoke ends should alternate more
// than the continuous band of rubber just outside the rim.
export function variation(image: Plane, e: Ellipse, scale: number) {
  let total = 0;
  for (let i = 0; i < RAYS; i++) {
    const a = sample(image, e, rays[i], e.ry * scale);
    const b = sample(image, e, rays[(i + 3) % RAYS], e.ry * scale);
    total += Math.abs(a - b) / (10 + a + b);
  }
  return total / RAYS;
}

// A ring and bright center dot alone can also be a badge. Check the
// intervening face away from both boundaries, even on a narrow ellipse.
export function hasSpokes(image: Plane, e: Ellipse) {
  return variation(image, e, 0.45) + variation(image, e, 0.58) > 0.08;
}
