import type { DetectedCircle, ImageDataLike } from './detect';

/** Measurements in the analysis image. The two radii share a hub and aspect. */
export interface DetectedWheel extends DetectedCircle {
  rimRadius: number;
  widthRatio: number;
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
    if (selected.length === 24) break;
  }
  return selected;
}

// Near the strongest vote clusters, look for a complete cap or rim edge.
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

interface Edge {
  lowerRise: number;
  fall: number;
  rise: number;
  exterior: number;
  coverage: number;
  brightness: number;
}

// Require transitions around the circumference. A few bright spokes or a
// straight sill cannot dominate the score. Sample both sides of each edge.
function profile(image: Plane, center: Point, aspect: number, limit: number): Edge[] {
  const { pixels, width: w } = image;
  const edges: Edge[] = [];
  for (let r = 0; r <= limit; r++) {
    let rise = 0, lowerRise = 0, fall = 0, light = 0, exterior = 0, sector = 0, coverage = 0;
    for (let i = 0; i < RAYS; i++) {
      const ray = rays[i];
      const x = ray.x * aspect, y = ray.y;
      const inner = ((center.y + y * (r - 1)) | 0) * w + ((center.x + x * (r - 1)) | 0);
      const outer = ((center.y + y * (r + 1)) | 0) * w + ((center.x + x * (r + 1)) | 0);
      const diff = pixels[outer] - pixels[inner];
      const edge = Math.min(1, Math.max(0, (Math.abs(diff) - 5) / 30));
      if (diff > 0 && i < RAYS / 2) lowerRise += edge;
      if (diff > 0) rise += edge;
      else fall += edge;
      // The shadow above a tire can be darker than the tread, while the
      // road below is lighter. Each arc may have its own edge polarity.
      sector += Math.sign(diff) * edge;
      if ((i + 1) % 6 === 0) {
        coverage += Math.min(1, Math.abs(sector) / 3);
        sector = 0;
      }
      light += pixels[inner];
      exterior += pixels[outer];
    }
    edges.push({ lowerRise: 2 * lowerRise / RAYS, rise: rise / RAYS, fall: fall / RAYS, coverage: coverage * 6 / RAYS, exterior: exterior / RAYS, brightness: light / RAYS });
  }
  return edges;
}

function measure(image: Plane, p: Point, aspect: number, minR: number, maxR: number, expectedLip?: number): DetectedWheel | undefined {
  const limit = Math.floor(Math.min(maxR, p.x / aspect - 2, (image.width - p.x) / aspect - 2,
    p.y - 2, image.height - p.y - 2));
  if (limit < minR) return;
  const scan = Math.floor(Math.min(limit * 1.17, p.x / aspect - 2, (image.width - p.x) / aspect - 2,
    p.y - 2, image.height - p.y - 2));
  const edges = profile(image, p, aspect, scan);
  let best: DetectedWheel | undefined;
  for (let r = minR; r <= limit; r++) {
    const tire = edges[r];
    // A narrow stripe that returns immediately to dark rubber is still
    // inside the tire. Look beyond it before accepting the outside edge.
    const beyond = edges[Math.min(scan, r + Math.max(4, Math.round(r * 0.14)))];
    const stripe = tire.exterior > beyond.exterior + 25 && beyond.exterior < 55;
    const darkEdge = tire.rise < 0.1 && tire.exterior < 40;
    // The lower arc is clear of the wheel arch. Give that boundary
    // additional weight when the top half lies in shadow.
    const outside = ((tire.rise + tire.fall) * tire.coverage * 0.5 + tire.lowerRise * 0.5)
      * (stripe || darkEdge ? 0.1 : 1);
    if (outside < 0.16 || tire.coverage < 0.46 || tire.brightness > 150) continue;
    const minLip = Math.max(5, Math.ceil(r * 0.44));
    const maxLip = Math.min(r - 3, Math.floor(r * 0.93));
    for (let rim = minLip; rim <= maxLip; rim++) {
      const lip = edges[rim];
      const inside = Math.max(lip.fall - lip.rise * 0.6, lip.rise * 0.65 - lip.fall * 0.6);
      if (inside < 0.3) continue;
      const rubber = edges[Math.round((r + rim) / 2) + 1].brightness;
      if (rubber > 136) continue;
      // Favor two supported boundaries, even if one is partly in shadow.
      // A raised rib on a sidewall can make a second strong dark ring.
      // Favor the actual metal-to-rubber contrast. A known fitted size
      // breaks close ties without supplying the measured radius itself.
      const contrast = Math.min(1, Math.abs(lip.brightness - rubber) / 100);
      const deviation = expectedLip === undefined ? 0 : Math.abs(rim / r - expectedLip);
      const prior = 1 - Math.min(0.25, Math.max(0, deviation - 0.05) * 2);
      const score = Math.sqrt(inside * outside) * (1 - rubber / 540) * (0.72 + 0.38 * contrast) * prior;
      if (!best || score > best.score) best = { x: p.x, y: p.y, r, rimRadius: rim, widthRatio: aspect, score };
    }
  }
  if (!best) return;
  let capScore = 0.38;
  for (let r = Math.max(2, Math.round(best.rimRadius * 0.08)); r <= best.rimRadius * 0.38; r++) {
    const strength = Math.max(edges[r].rise, edges[r].fall);
    if (strength > capScore) {
      best.hubRadius = r;
      capScore = strength;
    }
  }
  return best;
}

/** Search at reduced resolution, then refine the shared axis and both boundaries locally. */
export function findWheelRings(input: ImageDataLike, expectedLip?: number): DetectedWheel[] {
  const image = grayscale(input);
  const side = Math.min(image.width, image.height);
  const min = Math.max(9, Math.round(side * 0.046));
  const max = Math.floor(side * 0.49);
  const candidates: DetectedWheel[] = [];
  const peaks = hubCandidates(image, max);
  const centers = peaks.slice(0, 10).map((p) => refineHub(image, p, max));
  for (const center of [...centers, ...peaks]) {
    const initial = [1, 0.95, 0.9, 0.85, 0.8, 0.75]
      .map((aspect) => measure(image, center, aspect, min, max, expectedLip))
      .filter((hit): hit is DetectedWheel => !!hit)
      .sort((a, b) => b.score - a.score)[0];
    if (!initial || initial.score < 0.23) continue;
    const from = Math.max(min, initial.r - 5), to = initial.r + 5;
    let best = initial;
    const consider = (point: Point, aspect: number) => {
      const match = measure(image, point, aspect, from, to, expectedLip);
      if (match && match.score > best.score) best = match;
    };
    for (const offset of [1.5, 0.75]) {
      const ref = best;
      for (const dx of [-offset, 0, offset]) {
        for (const dy of [-offset, 0, offset]) {
          consider({ x: ref.x + dx, y: ref.y + dy }, ref.widthRatio);
        }
      }
      const aligned = best;
      for (const delta of [-0.045, -0.02, 0.02, 0.045]) {
        const ratio = aligned.widthRatio + delta;
        if (ratio <= 1.04 && ratio >= 0.68) consider(aligned, ratio);
      }
    }
    if (best.score >= 0.37) candidates.push(best);
  }

  // A side view typically contains two similarly sized wheels at about the
  // same height. Prefer such a pair over a single high-contrast distraction.
  candidates.sort((a, b) => b.score - a.score);
  let result = candidates.slice(0, 1);
  let score = candidates[0]?.score ?? 0;
  for (const a of candidates) {
    for (const b of candidates) {
      if (b.x - a.x < 1.1 * (a.r + b.r) || Math.abs(a.y - b.y) > Math.max(a.r, b.r)) continue;
      if (Math.min(a.r, b.r) / Math.max(a.r, b.r) < 0.68) continue;
      const pair = a.score + b.score - Math.abs(a.rimRadius / a.r - b.rimRadius / b.r);
      if (pair > score) {
        score = pair;
        result = [a, b];
      }
    }
  }
  return result;
}
