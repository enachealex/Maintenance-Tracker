import type { DetectedCircle, ImageDataLike } from './detect';

/** Measurements in the analysis image. The two radii share a hub and aspect. */
export interface DetectedWheel extends DetectedCircle {
  rimRadius: number;
  widthRatio: number;
  /** Horizontal shift per vertical pixel on a slanted wheel. */
  shear?: number;
  /** Present only when a distinct centre cap edge is visible. */
  hubRadius?: number;
}

type Plane = { width: number; height: number; pixels: Uint8Array };
type Point = { x: number; y: number };
const RAYS = 48;
const rays = Array.from({ length: RAYS }, (_, i) => {
  const angle = (i + 0.5) * Math.PI * 2 / RAYS;
  return { x: Math.cos(angle), y: Math.sin(angle) };
});

function grayscale({ width, height, data }: ImageDataLike): Plane {
  const pixels = new Uint8Array(width * height);
  for (let i = 0; i < pixels.length; i++) {
    const p = 4 * i;
    pixels[i] = (data[p] * 77 + data[p + 1] * 150 + data[p + 2] * 29) >> 8;
  }
  return { width, height, pixels };
}

// At a circular edge the local image gradient points toward or away from
// the hub. Accumulate both directions so even a black rim can contribute.
function hubCandidates({ pixels: p, width: w, height: h }: Plane, limit: number): Point[] {
  const votes = new Float32Array(p.length);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const a = p[i + w + 1] - p[i - w - 1];
      const b = p[i - w + 1] - p[i + w - 1];
      const dx = 2 * (p[i + 1] - p[i - 1]) + a + b;
      const dy = 2 * (p[i + w] - p[i - w]) + a - b;
      const strength = Math.sqrt(dx * dx + dy * dy);
      if (strength < 64) continue;
      const weight = Math.min(1, strength / 260);
      for (const sign of [-1, 1]) {
        const sx = sign * dx / strength, sy = sign * dy / strength;
        let u = x + 0.5 + sx * 3, v = y + 0.5 + sy * 3;
        for (let d = 3; d <= limit; d++, u += sx, v += sy) {
          if (u < 0 || v < 0 || u >= w || v >= h) break;
          votes[(v | 0) * w + (u | 0)] += weight;
        }
      }
    }
  }

  // Pool nearby votes to allow for shadows, perspective and pixel rounding.
  const peaks: (Point & { votes: number })[] = [];
  const spacing = Math.max(6, Math.round(limit * 0.08));
  for (let y = 5; y < h - 5; y += spacing) {
    for (let x = 5; x < w - 5; x += spacing) {
      let best = { x, y, votes: 0 };
      for (let v = y; v < Math.min(h - 5, y + spacing); v++) {
        for (let u = x; u < Math.min(w - 5, x + spacing); u++) {
          const i = v * w + u;
          let total = 0;
          for (let k = i - w; k <= i + w; k += w) total += votes[k - 1] + votes[k] + votes[k + 1];
          if (total > best.votes) best = { x: u + 0.5, y: v + 0.5, votes: total };
        }
      }
      if (best.votes >= 50) peaks.push(best);
    }
  }
  peaks.sort((a, b) => b.votes - a.votes);
  const selected: Point[] = [];
  for (const p of peaks) {
    if (selected.every((q) => Math.hypot(p.x - q.x, p.y - q.y) >= spacing)) selected.push(p);
    if (selected.length === 7) break;
  }
  return selected;
}

// Near the strongest vote clusters, look for a cap or rim edge.
// The fine radial scan below will decide whether it also has a tire.
function refineHub(image: Plane, guess: Point, max: number): Point {
  const { width, height, pixels } = image;
  let best = guess, top = 0;
  for (let y = guess.y - 6; y <= guess.y + 6; y += 2) {
    for (let x = guess.x - 6; x <= guess.x + 6; x += 2) {
      const limit = Math.min(max, x - 2, width - x - 2, y - 2, height - y - 2);
      for (const aspect of [1, 0.9, 0.8]) {
        for (let r = 3; r <= limit; r++) {
          let strength = 0;
          for (let i = 0; i < RAYS; i += 3) {
            const dx = rays[i].x * aspect, dy = rays[i].y;
            const inner = ((y + dy * (r - 1.5)) | 0) * width + ((x + dx * (r - 1.5)) | 0);
            const outer = ((y + dy * (r + 1.5)) | 0) * width + ((x + dx * (r + 1.5)) | 0);
            strength += Math.max(-60, Math.min(60, pixels[outer] - pixels[inner]));
          }
          const score = Math.abs(strength) + Math.min(40, r);
          if (score > top) {
            top = score;
            best = { x, y };
          }
        }
      }
    }
  }
  return best;
}

type Ellipse = Point & { rx: number; ry: number; shear: number };
type Rim = Ellipse & { score: number };

// Look for a wheel face surrounded on all sides by darker rubber. Sampling
// several ellipse shapes keeps strong straight edges and busy backgrounds
// from crowding out small or foreshortened wheels in a gradient vote.
function rimSeeds({ pixels, width, height }: Plane, min: number, max: number): Rim[] {
  const seeds: Rim[] = [];
  const offsets = new Int32Array(16 * 3);
  for (let ry = Math.max(6, min * 0.55); ry < max; ry *= 1.2) {
    const step = Math.max(2, Math.round(ry * 0.23));
    for (const aspect of [1, 0.78, 0.58]) {
      const rx = aspect * ry;
      for (let i = 0; i < 16; i++) {
        const { x, y } = rays[i * 3];
        const offset = (s: number) => Math.round(ry * y * s) * width + Math.round(rx * x * s);
        offsets[i * 3] = offset(0.65);
        offsets[i * 3 + 1] = offset(0.9);
        offsets[i * 3 + 2] = offset(1.17);
      }
      const mx = Math.ceil(rx * 1.17), my = Math.ceil(ry * 1.17);
      for (let y = my; y < height - my; y += step) {
        for (let x = mx; x < width - mx; x += step) {
          const index = y * width + x;
          let score = 0, dark = 0;
          for (let k = 0; k < offsets.length; k += 3) {
            const outer = pixels[index + offsets[k + 2]];
            const inner = (pixels[index + offsets[k]] + pixels[index + offsets[k + 1]]) / 2;
            if (outer < 115 && inner > outer + 14) dark++;
            score += Math.max(-60, Math.min(70, inner - outer)) - outer * 0.25;
          }
          if (dark >= 9 && score > 100) seeds.push({ x: x + 0.5, y: y + 0.5, rx, ry, score: score * dark * Math.sqrt(ry), shear: 0 });
        }
      }
    }
  }
  seeds.sort((a, b) => b.score - a.score);
  const selected: Rim[] = [];
  for (const p of seeds) {
    if (selected.every(q => Math.hypot(q.x - p.x, q.y - p.y) > Math.max(q.ry, p.ry) * 0.55 || Math.min(q.ry, p.ry) < Math.max(q.ry, p.ry) * 0.74)) selected.push(p);
    if (selected.length >= 48) break;
  }
  return selected;
}

function rimScore(image: Plane, e: Ellipse, span: number): number {
  const { x, y, rx, ry, shear } = e;
  if (rx < 0.5 * ry || rx > 1.065 * ry || ry < 5 || Math.abs(shear) > 0.45) return 0;
  const { width, height, pixels } = image;
  const pad = 1 + span / ry;
  if (Math.min(x, width - x) <= Math.hypot(rx, shear * ry) * pad ||
      Math.min(y, height - y) <= ry * pad) return 0;
  let score = 0;
  for (const ray of rays) {
    const dy = ray.y * ry, dx = ray.x * rx + shear * dy;
    const a = pixels[((y + dy * (2 - pad)) | 0) * width + ((x + dx * (2 - pad)) | 0)];
    const b = pixels[((y + dy * pad) | 0) * width + ((x + dx * pad) | 0)];
    score += Math.max(-0.5, Math.min(1, (a - b) / 48)) - Math.max(0, b - 85) / 150;
  }
  return score / RAYS;
}

// Tighten the sampling band as the fit improves. A lip has to separate
// metal and rubber in many directions, even between the spokes.
function fitRim(image: Plane, seed: Rim, precise: boolean): Rim {
  let best = seed;
  const steps = precise
    ? [0.03, 0.02, 0.01, 0.005]
    : [0.16, 0.11, 0.08, 0.06, 0.04, 0.025, 0.015, 0.01, 0.005];
  for (const factor of steps) {
    const step = Math.max(0.35, seed.ry * factor);
    const span = Math.max(0.9, step * 1.4);
    best = { ...best, score: rimScore(image, best, span) };
    const test = (e: Ellipse) => {
      const score = rimScore(image, e, span);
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

// Perspective and thin sidewalls can trap a local fit on a single spoke.
// Try alternate proportions around the same seed before discarding it.
function retryRim(image: Plane, seed: Rim) {
  const step = Math.max(1, seed.ry * 0.085);
  let best = { ...seed, score: 0 };
  for (let x = seed.x - step * 2; x <= seed.x + step * 2; x += step) {
    for (let y = seed.y - step * 2; y <= seed.y + step * 2; y += step) {
      for (const aspect of [0.54, 0.68, 0.84, 1]) {
        for (let ry = seed.ry - step * 2; ry <= seed.ry + step * 2; ry += step) {
          const e = { x, y, rx: ry * aspect, ry, shear: 0 };
          const score = rimScore(image, e, 1.85);
          if (score > best.score) best = { ...e, score };
        }
      }
    }
  }
  return fitRim(image, best, true);
}

// A bright lip around dark spokes can be just a pixel or two wide.
// Search the radii around strong gradient intersections separately.
function thinRims(image: Plane, min: number, max: number): Rim[] {
  const seeds: Rim[] = [];
  const peaks = hubCandidates(image, max);
  const centers = peaks.slice(0, 7).map(peak => refineHub(image, peak, max));
  for (const { x, y } of [...centers, ...peaks.slice(0, 5)]) {
    const limit = Math.min(max, y - 1, image.height - y - 1);
    let best: Rim | undefined;
    for (const aspect of [1, 0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 0.6]) {
      for (let ry = Math.ceil(min * 0.55); ry <= limit; ry++) {
        const e = { x, y, rx: aspect * ry, ry, shear: 0 };
        const score = rimScore(image, e, 1.5);
        if (!best || score > best.score) best = { ...e, score };
      }
    }
    if (best && best.score > 0.3) seeds.push(best);
  }
  return seeds;
}

function sample(image: Plane, e: Ellipse, ray: Point, r: number) {
  const dy = ray.y * r;
  const dx = ray.x * r * e.rx / e.ry + e.shear * dy;
  return image.pixels[((e.y + dy) | 0) * image.width + ((e.x + dx) | 0)];
}

// The road can be almost as dark as the tire. Reward a transition across
// the lower arcs even in shade, and discount the fender above the tread.
function tireEdge(image: Plane, e: Rim, r: number) {
  let lower = 0, upper = 0, road = 0, rubber = 0, bright = 0, darkFalls = 0;
  const step = 1.5;
  for (const ray of rays) {
    const mid = sample(image, e, ray, (e.ry + r) / 2);
    const inner = sample(image, e, ray, r - step);
    const outer = sample(image, e, ray, r + step);
    const diff = outer - inner;
    const edge = Math.min(1, Math.max(0, (Math.abs(diff) - 3) / 20));
    if (ray.y < 0) upper += edge;
    else {
      lower += edge;
      if (ray.y > 0.92) {
        // Near the contact patch look for rubber giving way to the road,
        // before a larger ring reaches a bright arch or a painted line.
        road += Math.min(1, Math.max(0, (diff - 3) / 24)) * (1 - Math.min(1, Math.max(0, inner - mid) / 40));
      }
    }
    if (diff < -10 && outer < 45) darkFalls++;
    rubber += mid;
    if (mid > 115 || inner > 135) bright++;
  }
  if (bright > RAYS * 0.18 || darkFalls > RAYS * 0.6) return 0;
  return (0.32 * upper + 0.85 * lower + 2.5 * road) / RAYS * (1 - rubber / RAYS / 260);
}

function capRadius(image: Plane, e: Ellipse) {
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

function measureTire(image: Plane, e: Rim, min: number, max: number, expectedLip?: number): DetectedWheel | undefined {
  const { x, y, rx, ry, shear } = e;
  const widthRatio = rx / ry;
  const room = Math.min(y, image.height - y, Math.min(x, image.width - x) / Math.hypot(widthRatio, shear));
  const limit = Math.min(max, ry * 2.1, room - 1.51);
  let score = 0, bestFit = 0, radius = 0;
  for (let r = Math.ceil(Math.max(min, ry + 3, ry * 1.1)); r <= limit; r++) {
    const outside = tireEdge(image, e, r);
    // A raised sidewall rib may look like a bright outer edge but goes
    // back to dark rubber around the entire wheel a few pixels later.
    const beyond = r + Math.max(6.5, r * 0.17);
    if (beyond < room) {
      let stripe = 0;
      for (const ray of rays) {
        const far = sample(image, e, ray, beyond);
        if (far < 55 && sample(image, e, ray, r + 1.5) > far + 25) stripe++;
      }
      if (stripe > RAYS * 0.55) continue;
    }
    // The entered size can break ties but may belong to a different photo.
    const deviation = Math.abs(ry / r - 0.7);
    const mismatch = expectedLip === undefined ? 0 : Math.abs(ry / r - expectedLip);
    const evidence = outside * (1 - Math.min(0.5, deviation * 1.5));
    const fit = evidence * (1 - Math.min(0.1, mismatch * 0.4));
    if (fit > bestFit) {
      bestFit = fit;
      score = evidence;
      radius = r;
    }
  }
  if (!radius) return;

  // A badge or a headlamp can have a bright circular outline around
  // an empty interior. Check for a wheel face within the lip.
  let face = 0;
  for (const ray of rays) {
    face += (sample(image, e, ray, ry * 0.15) + sample(image, e, ray, ry * 0.45)) / 2
      - sample(image, e, ray, (ry + radius) / 2);
  }
  if (face / RAYS < 26) return;
  return { x, y, r: radius, rimRadius: Math.round(ry), widthRatio, shear, hubRadius: capRadius(image, e), score: e.score * Math.sqrt(score) };
}

export function findWheelRings(input: ImageDataLike, expectedLip?: number): DetectedWheel[] {
  const image = grayscale(input);
  const side = Math.min(image.width, image.height);
  const long = Math.max(image.width, image.height);
  const min = Math.max(9, Math.round(side * 0.065), Math.round(long * 0.044));
  const max = Math.floor(side * 0.49);
  const candidates: DetectedWheel[] = [];
  const consider = (rim: Rim) => {
    if (rim.score < 0.69 || rim.ry < Math.max(min * 0.55, long * 0.027)) return;
    const wheel = measureTire(image, rim, Math.round(min * 0.8), max, expectedLip);
    // Small chrome rings on the body (badges, lights) often imitate a
    // wheel. Require stronger evidence when the tread is barely resolved.
    if (!wheel || wheel.y < image.height * 0.35) return;
    if (wheel.score >= (wheel.r < min ? 0.6 : 0.46)) candidates.push(wheel);
  };
  for (const seed of thinRims(image, min, max)) {
    consider(fitRim(image, seed, true));
    consider(fitRim(image, seed, false));
  }
  for (const seed of rimSeeds(image, min, max)) {
    let rim = fitRim(image, seed, false);
    if (seed.ry >= min * 0.63 && rim.score < 0.85) {
      const other = retryRim(image, seed);
      if (other.score > rim.score) rim = other;
    }
    consider(rim);
  }

  // A side view typically contains two similarly sized wheels at about the
  // same height. Prefer such a pair over a single high-contrast distraction.
  candidates.sort((a, b) => b.score - a.score);
  let result = candidates.slice(0, 1);
  let score = candidates[0]?.score ?? 0;
  for (const a of candidates) {
    for (const b of candidates) {
      if (b.x - a.x < 1.1 * (a.r + b.r) || Math.abs(a.y - b.y) > Math.max(a.r, b.r) * 1.4) continue;
      if (Math.min(a.r, b.r) / Math.max(a.r, b.r) < 0.56) continue;
      const pair = a.score + b.score - Math.abs(a.rimRadius / a.r - b.rimRadius / b.r);
      if (pair > score) {
        score = pair;
        result = [a, b];
      }
    }
  }
  return result;
}
