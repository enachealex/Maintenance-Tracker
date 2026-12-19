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
function fitEllipse(
  image: Plane, seed: Rim, scoreAt: typeof rimScore, steps: number[],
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

function fitRim(image: Plane, seed: Rim, precise: boolean): Rim {
  const steps = precise
    ? [0.03, 0.02, 0.01, 0.005]
    : [0.16, 0.11, 0.08, 0.06, 0.04, 0.025, 0.015, 0.01, 0.005];
  return fitEllipse(image, seed, rimScore, steps, 0.9);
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

type WheelCandidate = DetectedWheel & { hintedRadius?: number };

function measureTire(image: Plane, e: Rim, min: number, max: number, expectedLip?: number): WheelCandidate | undefined {
  const { x, y, rx, ry, shear } = e;
  const widthRatio = rx / ry;
  const room = Math.min(y, image.height - y, Math.min(x, image.width - x) / Math.hypot(widthRatio, shear));
  const limit = Math.min(max, ry * 2.1, room - 1.51);
  let score = 0, bestFit = 0, radius = 0, hintedRadius = 0;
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
      hintedRadius = r;
    }
    if (evidence > score) {
      score = evidence;
      radius = r;
    }
  }
  if (!radius) return;

  // A badge or a headlamp can have a bright circular outline around
  // an empty interior. Check for a wheel face within the lip.
  let face = 0, middle = 0;
  for (const ray of rays) {
    const mid = sample(image, e, ray, ry * 0.45);
    middle += mid;
    face += (sample(image, e, ray, ry * 0.15) + mid) / 2
      - sample(image, e, ray, (ry + radius) / 2);
  }
  if (face / RAYS < 26 || (middle / RAYS < 35 && !hasSpokes(image, e))) return;
  return {
    x, y, r: radius, hintedRadius, rimRadius: Math.round(ry), widthRatio, shear,
    hubRadius: capRadius(image, e), score: e.score * Math.sqrt(score),
  };
}

function brightWheels(image: Plane, expectedLip?: number) {
  const side = Math.min(image.width, image.height);
  const long = Math.max(image.width, image.height);
  const min = Math.max(9, Math.round(side * 0.065), Math.round(long * 0.044));
  const max = Math.floor(side * 0.49);
  const candidates: WheelCandidate[] = [];
  const consider = (rim: Rim) => {
    if (rim.score < 0.69 || rim.ry < Math.max(min * 0.55, long * 0.027)) return;
    const wheel = measureTire(image, rim, Math.round(min * 0.8), max, expectedLip);
    // Small chrome rings on the body (badges, lights) often imitate a
    // wheel. Require stronger evidence when the tread is barely resolved.
    if (!wheel || wheel.y < image.height * 0.35) return;
    if (wheel.score >= (wheel.r < min ? 0.6 : 0.46)) candidates.push(wheel);
  };
  const thin = thinRims(image, min, max);
  for (const seed of thin) {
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
  return { found: result, thin };
}

// A dark metal face and the sidewall can have much the same brightness.
// Normalize local contrast against nearby highlights to reveal spoke edges
// without amplifying very dark noise. Only run this pass for missing wheels.
function texture({ pixels: p, width: w }: Plane) {
  const detail = new Uint8Array(p.length);
  for (let i = w + 1; i < p.length - w - 1; i++) {
    if (i % w === 0 || i % w === w - 1) continue;
    let lo = p[i], hi = p[i];
    for (let j = i - w; j <= i + w; j += w) {
      lo = Math.min(lo, p[j - 1], p[j], p[j + 1]);
      hi = Math.max(hi, p[j - 1], p[j], p[j + 1]);
    }
    detail[i] = Math.min(115, (hi - lo) * 165 / (56 + hi * 0.8)) + Math.min(65, p[i] * 0.75);
  }
  return detail;
}

// Scan the lower body for detailed ellipses with a smoother, dark border.
// The horizontal stride follows the projected width, even at steep angles.
function textureSeeds(image: Plane, detail: Uint8Array): Rim[] {
  const { width, height, pixels } = image;
  const side = Math.min(width, height);
  const seeds: Rim[] = [];
  const inner = new Int32Array(16);
  const outer = new Int32Array(16);
  const middle = new Int32Array(16);
  for (let ry = Math.max(8, Math.round(side * 0.046)); ry < side * 0.3; ry *= 1.2) {
    const step = Math.max(2, Math.round(ry * 0.2));
    for (const aspect of [0.23, 0.34, 0.47, 0.62, 0.8, 0.98]) {
      const rx = aspect * ry;
      if (rx < 3) continue;
      const across = Math.max(2, Math.round(rx * 0.3));
      for (let i = 0; i < 16; i++) {
        const { x, y } = rays[i * 3];
        const offset = (s: number) => Math.round(ry * y * s) * width + Math.round(rx * x * s);
        inner[i] = offset(0.78);
        middle[i] = offset(0.98);
        outer[i] = offset(1.16);
      }
      const mx = Math.ceil(rx * 1.16), my = Math.ceil(ry * 1.16);
      for (let y = Math.max(my, Math.round(height * 0.46)); y < height - my; y += step) {
        for (let x = mx; x < width - mx; x += across) {
          const j = y * width + x;
          let score = 0, quiet = 0;
          for (let k = 0; k < 16; k++) {
            const out = j + outer[k];
            const rubber = pixels[out];
            if (detail[out] < 88 && rubber < 130) quiet++;
            score += (detail[j + inner[k]] + detail[j + middle[k]]) / 2
              - detail[out] - Math.max(0, rubber - 60) * 0.08;
          }
          if (quiet >= 6 && score > 140) {
            seeds.push({ x: x + 0.5, y: y + 0.5, rx, ry, score: score * (quiet + 8) * Math.sqrt(ry), shear: 0 });
          }
        }
      }
    }
  }
  return distinctRims(seeds, 58, 0.4, 0.37, 0.71);
}

function distinctRims(seeds: Rim[], limit: number, dx: number, dy: number, ratio: number) {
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

function fitsInImage(image: Plane, e: Ellipse, margin: number) {
  const { x, y, rx, ry, shear } = e;
  if (rx < Math.max(3, ry * 0.14) || rx > ry * 1.06 || ry < 6 || Math.abs(shear) > 0.5) return false;
  return Math.min(x, image.width - x) > Math.hypot(rx, shear * ry) * (1 + margin / ry) &&
    Math.min(y, image.height - y) > ry + margin;
}

function spokeEdge(detail: Plane, e: Ellipse, span: number) {
  if (!fitsInImage(detail, e, span)) return 0;
  const gap = span / e.ry;
  let sum = 0, support = 0;
  for (const ray of rays) {
    const near = sample(detail, e, ray, e.ry * (1 - gap));
    const mid = sample(detail, e, ray, e.ry);
    const far = sample(detail, e, ray, e.ry * (1 + gap));
    const diff = (near + mid * 2) / 3 - far;
    sum += Math.max(-55, Math.min(80, diff));
    if (diff > 17) support++;
  }
  return (sum / RAYS + support) / 128;
}

function lipEdge(image: Plane, e: Ellipse, gap: number) {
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

// Spokes alternate around the hub but continue in the radial direction.
// Reject empty chrome rings and reflections even if the outline fits.
function spokeScore(image: Plane, detail: Plane, e: Rim) {
  if (!fitsInImage(image, e, 2)) return 0;
  let tangent = 0, radial = 0, inside = 0, rubber = 0;
  for (let i = 0; i < RAYS; i++) {
    const ray = rays[i];
    const a = sample(image, e, ray, e.ry * 0.56);
    const b = sample(image, e, ray, e.ry * 0.7);
    const c = sample(image, e, ray, e.ry * 0.84);
    const adj = sample(image, e, rays[(i + 1) % RAYS], e.ry * 0.7);
    tangent += Math.abs(adj - b) / (20 + b + adj);
    radial += Math.abs(a - c) / (20 + a + c);
    inside += sample(detail, e, ray, e.ry * 0.7);
    rubber += sample(image, e, ray, e.ry + 2);
  }
  // An almost continuous chrome lip can enclose a very dark face.
  // Still require variation across spokes to rule out a hollow ring.
  const chrome = e.score > 0.97 && e.rx / e.ry < 0.5 && tangent / RAYS > 0.12;
  if (inside / RAYS < (chrome ? 38 : 72) || rubber / RAYS > 90 || tangent / RAYS < 0.08) return 0;
  return e.score + Math.max(0, tangent - radial) / RAYS + tangent / RAYS * 0.2;
}

// In oblique views the tread extends beside the rim. Put more weight on
// the contact patch and check the rubber away from the metal highlight.
function projectedTire(image: Plane, e: Ellipse, ratio = 0.76) {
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

function projectedRims(image: Plane, detail: Plane, seed: Rim, long: number): Rim[] {
  const coarse = [0.16, 0.13, 0.1, 0.08, 0.06, 0.04, 0.025, 0.015, 0.01];
  const fine = [0.072, 0.045, 0.032, 0.02, 0.011];
  const fitLip = (rim: Rim, steps = coarse) => fitEllipse(image, rim, lipEdge, steps, 1.5);
  // A textured boundary may be the spokes, the lip or a raised sidewall.
  // Fit the real grayscale edge from each starting point before scoring.
  const spokes = fitEllipse(detail, seed, spokeEdge, coarse, 2.5, 1.6);
  const rims = [
    fitLip(spokes, fine), fitLip(seed),
    fitLip({ ...seed, rx: seed.rx * 0.85, ry: seed.ry * 0.84 }),
  ];
  if (seed.rx < seed.ry * 0.58) {
    for (const shear of [-0.14, 0.14]) rims.push(fitLip({ ...seed, shear }));
  }
  // When highlights on one side pull the ellipse away from the hub,
  // retry a smaller rim against each side of the original ellipse.
  const strongest = rims.reduce((best, e) => e.score > best.score ? e : best);
  if (strongest.score > 0.58) {
    const step = strongest.ry * 0.1;
    for (const dy of [-step, step]) {
      rims.push(fitLip({ ...strongest, y: strongest.y + dy, ry: strongest.ry - step }, fine));
    }
  }
  // For a thin highlight on a narrow, dark wheel the seed can land
  // one search step off center. Check the rim at those offsets.
  if (seed.rx < seed.ry * 0.5 && seed.ry >= long * 0.06) {
    const ry = seed.ry * 0.88;
    for (const shear of [-0.16, 0, 0.16]) {
      const guess = { ...seed, rx: ry * 0.45, ry, shear };
      const rough = fitEllipse(image, guess, lipEdge, [0.11], 2, 0.4);
      if (rough.score >= 0.64) rims.push(fitLip(rough, fine));
    }
  }
  return rims;
}

// In deep shade the gaps between spokes can be darker than the tire.
// Use local range for these faces. A dark but featureless patch contributes
// little, even when a reflection makes one side of it very bright.
function localContrast({ pixels: p, width, height }: Plane): Plane {
  const pixels = new Uint8Array(p.length);
  for (let y = 1; y < height - 1; y++) {
    for (let i = y * width + 1; i < (y + 1) * width - 1; i++) {
      const a = p[i + 1], b = p[i - 1], c = p[i + width], d = p[i - width];
      const hi = Math.max(a, b, c, d, p[i]), lo = Math.min(a, b, c, d, p[i]);
      pixels[i] = Math.min(170, (hi - lo) * 220 / (30 + hi)) + Math.min(85, p[i] * 0.8);
    }
  }
  return { width, height, pixels };
}

// Relative variation along a ring. The spoke ends should alternate more
// than the continuous band of rubber just outside the rim.
function variation(image: Plane, e: Ellipse, scale: number) {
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
function hasSpokes(image: Plane, e: Ellipse) {
  return variation(image, e, 0.45) + variation(image, e, 0.58) > 0.08;
}

function darkRubber(value: number) {
  return Math.max(-1, Math.min(1, (value - 7) / 11, (85 - value) / 35));
}

function darkFace(image: Plane, detail: Plane, e: Ellipse, stride = 1) {
  const { rx, ry } = e;
  if (ry < 10 || rx > ry * 1.04 || Math.abs(e.shear) > 0.45 || !fitsInImage(image, e, ry * 0.14)) return 0;
  const center = image.pixels[Math.floor(e.y) * image.width + Math.floor(e.x)];
  let hub = 0, score = 0, contrast = 0, dark = 0, light = 0, sector = 0, support = 0;
  for (let i = 0; i < RAYS; i += stride) {
    const v = rays[i];
    const a = sample(image, e, v, ry * 0.62);
    const b = sample(image, e, v, ry * 0.81);
    const c = sample(image, e, v, ry * 0.9);
    const low = Math.min(a, b, c), high = Math.max(a, b, c);
    // A bright center cap should surround the axis. Ignore off-center
    // reflections that light up just one side of the hub.
    if (center > 60) {
      const cap = sample(image, e, v, ry * 0.12);
      if (cap > 85 && Math.abs(cap - center) < 24 && sample(image, e, v, ry * 0.3) < 65) hub++;
    }
    contrast += sample(detail, e, v, ry * 0.72) - sample(detail, e, v, ry * 1.1);
    if (low < 11) {
      dark++;
      sector++;
    }
    if (high > 26) light++;
    // Cap support per quadrant. A single shadow cannot supply all the gaps.
    if ((i + stride) % (RAYS / 4) === 0) {
      support += Math.min(sector, RAYS / (8 * stride));
      sector = 0;
    }
    score += darkRubber(sample(image, e, v, ry * 1.04)) + darkRubber(sample(image, e, v, ry * 1.12))
      - Math.min(2, Math.max(0, high - 70) * 0.04) + Math.max(0, (15 - low) / 10) + Math.min(1, high / 32);
  }
  const capSupport = Math.max(0, hub - 0.65 * RAYS / stride);
  return (score + capSupport * 5 + Math.min(light, dark) * 1.25 + contrast * 0.012 + support * 1.4) / RAYS * stride
    + Math.log(ry * rx) * 0.15;
}

function darkSeeds(image: Plane, detail: Plane) {
  const { width, height, pixels } = image;
  const side = Math.min(width, height);
  const seeds: Rim[] = [];
  for (let ry = Math.max(13, side * 0.055); ry < side * 0.27; ry *= 1.16) {
    const stepY = Math.round(ry * 0.15);
    const mid = Math.round(ry * 0.52) * width, dy = Math.round(ry * 0.54) * width;
    for (const aspect of [0.18, 0.27, 0.35, 0.49, 0.64, 0.8, 0.96]) {
      const rx = ry * aspect;
      if (rx < 3) continue;
      const dx = Math.round(rx * 0.55), stepX = Math.round(rx * 0.23);
      for (let y = Math.max(Math.ceil(ry * 1.14), Math.round(height * 0.46)); y < height - ry * 1.14; y += stepY) {
        for (let x = Math.ceil(rx * 1.14); x < width - rx * 1.14; x += stepX) {
          const i = y * width + x;
          // Discard uniform shadows and painted areas before the radial scan.
          if (pixels[i + mid] > 80 || pixels[i - mid] > 85) continue;
          const a = pixels[i - dx], b = pixels[i + dx], c = pixels[i - dy], d = pixels[i + dy];
          const f = pixels[i - dy - dx], g = pixels[i + dy + dx];
          if (Math.min(a, b, c, d, f, g) > 10 || Math.max(a, b, c, d, f, g) < 24) continue;
          const e = { x: x + 0.5, y: y + 0.5, rx, ry, shear: 0 };
          const score = darkFace(image, detail, e, 3);
          if (score > 4.95) seeds.push({ ...e, score });
        }
      }
    }
  }
  return distinctRims(seeds, 18, 0.48, 0.43, 0.71);
}

function darkWheels(image: Plane, detail: Plane) {
  const score = (p: Plane, e: Ellipse) => darkFace(p, detail, e);
  const refine = (p: Plane, e: Ellipse) => {
    const base = score(p, e);
    if (!base) return 0;
    return base + (variation(p, e, 0.6) + variation(p, e, 0.78) - 2 * variation(p, e, 1.12)) * 1.8;
  };
  const candidates: DetectedWheel[] = [];
  for (const seed of darkSeeds(image, detail)) {
    const rim = fitEllipse(image, seed, score, [0.12, 0.095, 0.07, 0.05, 0.032, 0.021, 0.013], 1);
    if (rim.score < 5.35) continue;
    // A dark fender can merge into one side of the rim. Try each side
    // separately, then check for smooth rubber and a distinct road edge.
    const offset = rim.rx * 0.14;
    for (const dx of [0, offset, -offset]) {
      const start = dx ? { ...rim, x: rim.x + dx, rx: rim.rx * 0.86, shear: 0 } : rim;
      const e = fitEllipse(image, start, refine, [0.065, 0.043, 0.025, 0.015, 0.008], 1);
      if (e.ry < Math.max(image.width, image.height) * 0.05 || e.score < 6.9 ||
          variation(image, e, 1.12) > 0.19 || !hasSpokes(image, e)) continue;
      const tire = projectedTire(image, e);
      if (tire.score < 0.39) continue;
      candidates.push({ ...tire, score: e.score + tire.score, hubRadius: capRadius(image, e) });
    }
  }
  return candidates;
}

// The far rim of a car photographed at an angle can be just a few
// pixels wide. Work at the observed wheel's scale if available. Without
// that cue, test both signs of the camera tilt and require stronger proof.
function narrowSeeds(image: Plane, detail: Plane, anchor?: DetectedWheel) {
  const { width, height, pixels } = image;
  const side = Math.min(width, height);
  const min = anchor ? Math.max(5, anchor.rimRadius * 0.46) : Math.max(10, side * 0.065);
  const max = anchor ? Math.min(side * 0.32, anchor.rimRadius * 1.12) : side * 0.23;
  const seeds: Rim[] = [];
  const offsets = new Int32Array(16 * 4);
  for (let ry = min; ry <= max; ry *= 1.18) {
    const stepY = Math.max(2, Math.round(ry * 0.18));
    for (const aspect of [0.18, 0.27, 0.38, 0.53]) {
      const rx = ry * aspect;
      if (rx < 2.4) continue;
      const stepX = Math.max(1, Math.round(rx * 0.32));
      for (const shear of anchor ? [0] : [-0.32, 0.32]) {
        for (let i = 0; i < 16; i++) {
          const v = rays[i * 3];
          const offset = (k: number) => Math.round(v.y * ry * k) * width + Math.round((v.x * rx + v.y * ry * shear) * k);
          offsets[4 * i] = offset(0.59);
          offsets[4 * i + 1] = offset(0.87);
          offsets[4 * i + 2] = offset(1.13);
          offsets[4 * i + 3] = offset(1.23);
        }
        const mx = Math.ceil(Math.hypot(rx, ry * shear) * 1.23), my = Math.ceil(ry * 1.23);
        for (let y = Math.max(my, Math.round(height * 0.43)); y < height - my; y += stepY) {
          if (anchor && Math.abs(anchor.y - y) > Math.max(anchor.rimRadius, ry) * 2.3) continue;
          for (let x = mx; x < width - mx; x += stepX) {
            if (anchor && (Math.abs(anchor.x - x) < (ry + anchor.rimRadius) * 1.18 ||
                Math.abs(x - width * 0.5) < width * 0.16 || Math.abs(x - anchor.x) > 9 * anchor.r)) continue;
            const j = y * width + x;
            let score = 0, light = 0;
            for (let i = 0; i < offsets.length; i += 4) {
              const a = j + offsets[i], b = j + offsets[i + 1], c = j + offsets[i + 2], f = j + offsets[i + 3];
              const outside = pixels[c] + pixels[f];
              if (outside > 225) light++;
              score += detail.pixels[a] + detail.pixels[b] - detail.pixels[c] - detail.pixels[f] - outside * 0.08;
            }
            if (light <= (anchor ? 9 : 10) && score > 320) {
              seeds.push({ x: x + 0.5, y: y + 0.5, rx, ry, shear, score: score * Math.sqrt(ry) });
            }
          }
        }
      }
    }
  }
  return distinctRims(seeds, anchor ? 18 : 30, 0.5, 0.46, 0.64);
}

function tiltedWheels(image: Plane, detail: Plane) {
  const candidates: DetectedWheel[] = [];
  const coarse = [0.15, 0.1, 0.075, 0.05, 0.035, 0.025, 0.015];
  const fine = [0.065, 0.04, 0.03, 0.017, 0.01];
  for (const seed of narrowSeeds(image, detail)) {
    const starts = [fitEllipse(image, seed, lipEdge, coarse, 1.5), fitEllipse(detail, seed, spokeEdge, coarse, 2.5, 1.6)];
    for (const start of starts) {
      const e = fitEllipse(image, start, lipEdge, fine, 1.5);
      if (Math.abs(e.shear) < 0.22 || e.score < 0.71 || e.ry < Math.max(image.width, image.height) * 0.045) continue;
      const tire = projectedTire(image, e);
      if (tire.score < 0.33) continue;
      const spokes = variation(image, e, 0.7), rubber = variation(image, e, 1.12);
      const score = e.score + tire.score * 0.4 + spokes * 0.6 - rubber * 0.4;
      // With the wheel turned almost edge-on, only accept a narrow
      // ellipse if there is particularly clear contact with the road.
      const edgeOn = tire.widthRatio < 0.23 && tire.score > 0.55 && spokes > 0.12;
      if (!edgeOn && (score < 1.05 || spokes < rubber + 0.1)) continue;
      candidates.push({ ...tire, score, hubRadius: capRadius(image, e) });
    }
  }
  return candidates;
}

// Score six arcs separately to keep a highlight on a single spoke from
// dominating the fit when the projected rim is only a few pixels wide.
function narrowFace(image: Plane, e: Ellipse) {
  const { rx, ry } = e;
  if (ry < 4 || rx < Math.max(2.6, 0.135 * ry) || rx > 0.65 * ry || Math.abs(e.shear) > 0.45) return 0;
  if (Math.min(e.x, image.width - e.x) <= Math.hypot(rx, e.shear * ry) * 1.18 ||
      Math.min(e.y, image.height - e.y) <= ry * 1.18) return 0;
  let score = 0, consistent = 0, arc = 0;
  for (let i = 0; i < RAYS; i++) {
    const ray = rays[i];
    const a = sample(image, e, ray, ry * 0.7);
    const b = sample(image, e, ray, ry * 0.86);
    const c = sample(image, e, ray, ry * 0.96);
    const face = (Math.max(b, c) + c + a) / 3;
    const outside = (sample(image, e, ray, ry * 1.09) + sample(image, e, ray, ry * 1.18)) / 2;
    const diff = (face - outside) / (20 + 0.38 * outside);
    const q = Math.max(-0.65, Math.min(1, diff)) - Math.max(0, outside - 100) / 280;
    score += q;
    arc += q;
    if (i % 8 === 7) {
      consistent += Math.min(arc, 4);
      arc = 0;
    }
  }
  return (score + consistent * 0.7) / RAYS;
}

type Fit = Rim & { tire: number; edge: number };

// Small changes in the starting ellipse can move an edge by a pixel or
// two. Combine nearby fits, dropping outliers before accepting a guide.
function averageFit(fits: Fit[], minCount: number) {
  fits.sort((a, b) => b.score - a.score);
  const top = fits[0];
  if (!top) return;
  const group = fits.filter(e => Math.abs(e.x - top.x) < top.rx * 0.75 &&
    Math.abs(e.y - top.y) < top.ry * 0.42 && e.score >= top.score - 0.22).slice(0, 9);
  if (group.length < minCount) return;
  const trim = Math.floor(group.length / 5);
  const mean = (key: keyof Fit) => {
    const values = group.map(e => e[key]).sort((a, b) => a - b).slice(trim, group.length - trim);
    return values.reduce((sum, v) => sum + v, 0) / values.length;
  };
  return {
    x: mean('x'), y: mean('y'), rx: mean('rx'), ry: mean('ry'), shear: mean('shear'),
    score: mean('score'), edge: mean('edge'), tire: mean('tire'),
  };
}

// A black far rim can have the opposite contrast to a silver one. Look
// for a lighter lip around a dark face, with rubber towards the car and
// a separate transition to the background and the ground on the outside.
function innerLip(image: Plane, e: Ellipse, stride = 1) {
  const { rx, ry } = e;
  if (rx > 0.38 * ry || Math.abs(e.shear) > 0.25 || !fitsInImage(image, e, ry * 0.52)) return 0;
  const side = Math.sign(e.x - image.width / 2);
  const contrast = (v: number) => Math.min(1, Math.max(-0.5, v));
  let score = 0, strong = 0, dark = 0;
  for (let i = 0; i < RAYS; i += stride) {
    const ray = rays[i];
    const a = sample(image, e, ray, ry * 0.43), b = sample(image, e, ray, ry * 0.68);
    const edge = Math.max(sample(image, e, ray, ry * 0.93), sample(image, e, ray, ry * 1.02));
    const far = sample(image, e, ray, ry * 1.28);
    const base = Math.min(a, b);
    const q = Math.min(1, Math.max(-0.6, (edge - (a + b) / 2) / (10 + 0.3 * edge))) - Math.max(0, base - 25) * 0.022;
    if (base < 16) dark++;
    if (q > 0.46) strong++;
    score += q - Math.min(1, Math.max(0, edge - 90) / 70) - Math.min(1, Math.max(0, b - 55) / 85);
    if (ray.x * side > 0.5) {
      const outside = sample(image, e, ray, ry * 1.44);
      score += contrast((outside - edge) / 48) + contrast((outside - far) / 36);
    }
    if (ray.y > 0.93) {
      score += 3 * contrast((sample(image, e, ray, ry * 1.5) - sample(image, e, ray, ry * 1.18)) / 40);
    }
    if (ray.x * side < -0.45 && ray.y > 0) score += contrast((edge - far) / 12);
  }
  return (score + dark * 0.6 + strong * 0.3) * stride / RAYS;
}

function darkFarWheel(image: Plane, anchor: DetectedWheel) {
  const { width, height, pixels } = image;
  const side = Math.sign(anchor.x - width / 2);
  const tilt = anchor.shear ?? 0;
  if (!side || anchor.widthRatio > 0.55 || anchor.rimRadius < 21 || Math.abs(tilt) > 0.25) return;
  // A broad sidewall can hide the lip entirely at this angle.
  if (anchor.rimRadius / anchor.r < 0.68) return;
  const seeds: Rim[] = [];
  const x0 = Math.round(anchor.x + 0.85 * anchor.r * side);
  for (let ry = anchor.r * 0.4; ry <= anchor.r * 0.8; ry *= 1.1) {
    const y0 = Math.round(Math.max(ry * 1.15, anchor.y - anchor.r * 1.85, height * 0.42));
    for (const aspect of [0.16, 0.2, 0.25]) {
      const rx = ry * aspect;
      if (rx < 3) continue;
      for (const shear of tilt ? [tilt, 0] : [0]) {
        for (let y = y0; y <= anchor.y + 0.3 * anchor.r; y += Math.round(ry * 0.115)) {
          for (let x = x0; x >= 5 && x < width - 5 && Math.abs(x - anchor.x) < anchor.r * 4; x += side) {
            if (pixels[y * width + x] > 49) continue;
            const e = { x: x + 0.5, y: y + 0.5, rx, ry, shear };
            const score = innerLip(image, e, 3);
            if (score > 1.35) seeds.push({ ...e, score });
          }
        }
      }
    }
  }

  // Use the measured rim fraction to disambiguate competing tire edges.
  const ratio = Math.max(0.78, anchor.rimRadius / anchor.r);
  const refine = (p: Plane, e: Ellipse) => {
    const lip = innerLip(p, e);
    if (lip < 1.45) return 0;
    const tire = projectedTire(p, e, ratio);
    if (!tire.r) return 0;
    return lip + tire.score * 1.4 - Math.abs(e.ry / tire.r - ratio) * 2 + variation(p, e, 0.32) * 0.8;
  };
  const fits: Fit[] = [];
  for (const seed of distinctRims(seeds, 32, 0.32, 0.27, 0.83)) {
    const start = fitEllipse(image, seed, (p, e) => innerLip(p, e), [0.12, 0.08, 0.06, 0.04, 0.025, 0.015], 1);
    if (start.score < 1.9) continue;
    const e = fitEllipse(image, start, refine, [0.09, 0.065, 0.04, 0.025, 0.015], 1);
    if (e.ry < anchor.rimRadius * 0.5 || e.ry > anchor.rimRadius * 0.92 || Math.abs(e.shear - tilt) > 0.16) continue;
    const lip = innerLip(image, e);
    if (lip < 2 || variation(image, e, 0.7) < 0.15) continue;
    const tire = projectedTire(image, e, ratio);
    if (tire.score < 0.38 || Math.abs(e.ry / tire.r - ratio) > 0.08) continue;
    const score = lip + tire.score * 1.4 + e.ry / anchor.rimRadius * 0.8 - Math.abs(e.shear - tilt) * 0.6;
    fits.push({ ...e, score, tire: tire.r, edge: tire.score });
  }
  const e = averageFit(fits, 1);
  if (!e || innerLip(image, e) < 1.8 || !hasSpokes(image, e)) return;
  const tire = projectedTire(image, e, ratio);
  if (tire.score < 0.34 || Math.abs(e.ry / tire.r - anchor.rimRadius / anchor.r) > 0.12) return;
  // Edge-on wheels can be closer than the sum of the vertical radii.
  const span = anchor.r * Math.hypot(anchor.widthRatio, tilt) + tire.r * Math.hypot(tire.widthRatio, tire.shear);
  if (Math.abs(e.x - anchor.x) < 1.5 * span) return;
  return { ...tire, hubRadius: capRadius(image, e) };
}

function farWheel(image: Plane, detail: Plane, anchor: DetectedWheel) {
  const fits: Fit[] = [];
  const coarse = [0.16, 0.11, 0.08, 0.06, 0.04, 0.023, 0.012], fine = [0.063, 0.042, 0.027, 0.017, 0.01];
  for (const seed of narrowSeeds(image, detail, anchor)) {
    // A more distant wheel normally looks both smaller and narrower.
    const aspect = Math.min(1, anchor.widthRatio * seed.ry / anchor.rimRadius);
    const guess = { ...seed, rx: seed.ry * aspect, shear: anchor.shear ?? 0 };
    const rims = [
      fitEllipse(image, seed, narrowFace, coarse, 2),
      fitEllipse(image, guess, narrowFace, coarse, 2),
      fitEllipse(image, guess, lipEdge, coarse, 1.5),
      fitEllipse(image, { ...seed, rx: seed.rx * 0.82, ry: seed.ry * 0.85, shear: guess.shear }, narrowFace, coarse, 2),
    ];
    for (const e of [...rims, ...rims.map(r => fitEllipse(image, r, lipEdge, fine, 1.5))]) {
      if (e.ry < anchor.rimRadius * 0.47 || e.ry > anchor.rimRadius * 1.18) continue;
      const face = narrowFace(image, e), lip = lipEdge(image, e, 1.5);
      if (face < 0.3 || lip < 0.3) continue;
      const tire = projectedTire(image, e);
      if (tire.score < 0.13) continue;
      const sizeError = Math.abs(anchor.rimRadius / anchor.r - e.ry / tire.r);
      const angleError = Math.abs(anchor.widthRatio * (e.ry / anchor.rimRadius) - e.rx / e.ry);
      const separation = Math.abs(anchor.x - e.x) / Math.max(tire.r, anchor.r);
      if (Math.abs(anchor.y - e.y) > 2.3 * Math.max(e.ry, anchor.rimRadius) ||
          separation < 1.5 || separation > 9 || sizeError > 0.18 || angleError > 0.45) continue;
      const score = face + lip * 0.45 + tire.score * 0.34 - angleError * 0.2 - sizeError * 0.5
        - Math.abs(guess.shear - e.shear) * 0.5 + variation(image, e, 0.7) * 0.4 - variation(image, e, 1.12) * 0.5;
      fits.push({ ...e, score, tire: tire.r, edge: tire.score });
    }
  }
  const e = averageFit(fits, 2);
  if (!e || fits[0].score < 1.32 || e.edge < 0.32 || e.score < (e.ry < 10 ? 1.28 : 1.45)) return;
  if (!fitsInImage(image, e, 2) || narrowFace(image, e) < 0.6 || !hasSpokes(image, e)) return;
  return {
    x: e.x, y: e.y, r: Math.round(e.tire), rimRadius: Math.round(e.ry),
    widthRatio: e.rx / e.ry, shear: e.shear, score: e.score, hubRadius: capRadius(image, e),
  };
}

function compatibleWheels(a: DetectedWheel, b: DetectedWheel) {
  const largest = Math.max(a.r, b.r);
  const tilted = Math.abs(a.shear ?? 0) > 0.22 && Math.abs((a.shear ?? 0) - (b.shear ?? 0)) < 0.1;
  return Math.abs(a.x - b.x) >= 1.25 * (a.r + b.r) && Math.abs(a.y - b.y) <= (tilted ? 1.9 : 1.55) * largest &&
    Math.min(a.r, b.r) >= largest * 0.49 && Math.abs(a.rimRadius / a.r - b.rimRadius / b.r) <= 0.18;
}

function addProjectedWheels(image: Plane, found: WheelCandidate[], thin: Rim[]) {
  const detail = { ...image, pixels: texture(image) };
  const candidates: DetectedWheel[] = [];
  const long = Math.max(image.width, image.height);
  const seeds = textureSeeds(image, detail.pixels);
  for (const seed of seeds.slice(0, 28)) {
    if (seed.ry < long * 0.031 || found.some(w => Math.abs(w.x - seed.x) < 1.5 * w.r)) continue;
    for (const e of projectedRims(image, detail, seed, long)) {
      if (e.ry < Math.max(11, long * (found.length ? 0.037 : 0.043)) || e.rx < Math.max(4, e.ry * 0.2) ||
          e.score < 0.76 || e.y < image.height * 0.5) continue;
      const quality = spokeScore(image, detail, e);
      if (quality < 0.9) continue;
      const tire = projectedTire(image, e);
      if (tire.score < 0.23) continue;
      candidates.push({ ...tire, score: quality + tire.score * 0.3, hubRadius: capRadius(image, e) });
    }
  }
  completePair(found, candidates);
  if (found.length !== 1) return;

  // A confirmed wheel lets a partially lit lip qualify when the spoke
  // pattern is clear and the adjacent rubber is much more uniform.
  const other: DetectedWheel[] = [];
  const consider = (e: Rim) => {
    if (e.score < 0.7 || e.ry < long * 0.036 || e.y < image.height * 0.45 || e.rx < 0.2 * e.ry) return;
    const quality = spokeScore(image, detail, e);
    if (quality < 0.82 || !fitsInImage(image, e, e.ry * 0.12)) return;
    const spokes = variation(image, e, 0.7);
    if (spokes < 0.32 || spokes - variation(image, e, 1.12) < 0.12) return;
    const tire = projectedTire(image, e);
    if (tire.score >= 0.23) other.push({ ...tire, score: quality + tire.score * 0.3, hubRadius: capRadius(image, e) });
  };
  for (const seed of thin) consider(fitEllipse(image, seed, lipEdge, [0.07, 0.05, 0.032, 0.02, 0.013], 1.5));
  for (const seed of seeds) {
    if (seed.ry <= long * 0.03 || Math.abs(found[0].x - seed.x) <= 1.4 * found[0].r || seed.rx >= 0.6 * seed.ry) continue;
    const smaller = { ...seed, rx: seed.rx * 0.8, ry: seed.ry * 0.8 };
    consider(fitEllipse(image, smaller, lipEdge, [0.072, 0.045, 0.032, 0.02, 0.011], 1.5));
  }
  completePair(found, other);
}

// Keep all strong original matches. A second guide needs independent
// evidence as well as compatible spacing and proportions.
function completePair(found: WheelCandidate[], candidates: DetectedWheel[]) {
  candidates.sort((a, b) => b.score - a.score);
  for (const wheel of candidates) {
    if (found.length && !compatibleWheels(found[0], wheel)) continue;
    found.push(wheel);
    if (found.length === 2) break;
  }
}

export function findWheelRings(input: ImageDataLike, expectedLip?: number): DetectedWheel[] {
  const image = grayscale(input);
  const { found, thin } = brightWheels(image, expectedLip);
  if (found.length < 2) addProjectedWheels(image, found, thin);
  if (found.length < 2) {
    const detail = localContrast(image);
    if (found.length) {
      const second = farWheel(image, detail, found[0]);
      if (second) completePair(found, [second]);
    } else {
      completePair(found, tiltedWheels(image, detail));
      if (!found.length) completePair(found, darkWheels(image, detail));
    }
    if (found.length === 1) {
      const second = darkFarWheel(image, found[0]);
      if (second) found.push(second);
    }
  }
  // Select the hubs and rims entirely from the photo. An entered size
  // may only break a near tie between two nearby outer tire edges.
  return found.sort((a, b) => a.x - b.x).map(({ hintedRadius, ...wheel }) => {
    if (hintedRadius && Math.abs(hintedRadius - wheel.r) <= Math.max(1, wheel.r * 0.05)) {
      wheel.r = hintedRadius;
    }
    return wheel;
  });
}
