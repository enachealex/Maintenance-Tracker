import type { DetectedWheel } from './rings';
import type { Ellipse, Plane, Rim } from './ringGeometry.ts';
import { capRadius, distinctRims, fitEllipse, fitsInImage, hasSpokes, lipEdge, projectedTire, RAYS, rays, sample, variation } from './ringGeometry.ts';

// For blurred or distant wheels the brightest pixel often sits inside the
// rim. Average the face over a band and limit the support from each quadrant.
function faceContrast(image: Plane, e: Ellipse, stride = 1) {
  const { rx, ry, x, y, shear } = e;
  if (ry < 2.8 || rx < Math.max(1.65, ry * 0.115) || rx > ry || Math.abs(shear) > 0.45 ||
      Math.min(y, image.height - y) <= ry * 1.24 ||
      Math.min(x, image.width - x) <= Math.hypot(rx, ry * shear) * 1.24) return 0;
  let score = 0, support = 0, dark = 0, sector = 0, details = 0;
  for (let i = 0; i < RAYS; i += stride) {
    const v = rays[i];
    const a = sample(image, e, v, ry * 0.5), b = sample(image, e, v, ry * 0.8), c = sample(image, e, v, ry * 0.94);
    const inside = (a + b + c + Math.max(b, c)) * 0.25;
    const outside = Math.min(sample(image, e, v, ry * 1.12), sample(image, e, v, ry * 1.24));
    const q = Math.min(1, Math.max(-0.6, (inside - outside) / (26 + outside * 0.4))) - Math.max(0, outside - 110) / 250;
    if (q > 0.45) sector++;
    if (outside < 85) dark++;
    if (Math.max(a, b, c) - Math.min(a, b, c) > 30) details++;
    score += q;
    if ((i + stride) % (RAYS / 4) === 0) {
      support += Math.min(sector, RAYS / (8 * stride));
      sector = 0;
    }
  }
  return (score + 0.6 * support + 0.35 * dark + 0.16 * details) * stride / RAYS;
}

// At grazing angles a shift of one pixel changes the inferred diameter
// substantially. Use the de-skewed spacing as a soft wheelbase prior in
// tire radii. The fitted tire still needs an independent edge in the photo.
function spacingError(anchor: DetectedWheel, x: number, y: number, r: number) {
  if (anchor.widthRatio >= 0.55) return 0;
  const dx = Math.abs(x - anchor.x - (anchor.shear ?? 0) * (y - anchor.y));
  return Math.abs(dx / anchor.widthRatio / r - 8);
}

function distantSeeds(image: Plane, anchor: DetectedWheel) {
  const { width, height } = image;
  const seeds: Rim[] = [];
  const lip = anchor.rimRadius / anchor.r;
  const shear = anchor.shear ?? 0;
  const skipMiddle = Math.abs(anchor.x - width / 2) > 0.11 * width || anchor.widthRatio > 0.4;
  for (let ry = Math.max(3, anchor.rimRadius * 0.48); ry <= anchor.rimRadius * 1.01; ry *= 1.125) {
    const r = ry / lip;
    const stepY = Math.max(1, Math.round(ry * 0.14));
    const y0 = Math.max(Math.ceil(1.2 * ry), Math.round(height * 0.43), Math.round(anchor.y - 1.75 * anchor.r));
    const y1 = Math.min(height - 1.22 * ry, anchor.y + 0.69 * anchor.r);
    for (const scale of [0.6, 0.82, 1, 1.25]) {
      const aspect = Math.min(0.97, Math.max(0.14, anchor.widthRatio * scale * ry / anchor.rimRadius));
      const rx = ry * aspect;
      if (rx < 1.65) continue;
      const stepX = Math.max(1, Math.round(rx * 0.26));
      const mx = Math.ceil(Math.hypot(rx, shear * ry) * 1.24);
      for (let y = y0; y < y1; y += stepY) {
        for (let x = mx; x < width - mx; x += stepX) {
          const distance = Math.abs(x - anchor.x) / anchor.r;
          if (distance < 1.8 * anchor.widthRatio || distance > 10 * anchor.widthRatio) continue;
          if (skipMiddle && Math.abs(x - width * 0.5) < width * 0.16) continue;
          const e = { x: x + 0.5, y: y + 0.5, rx, ry, shear };
          const contrast = faceContrast(image, e, 3);
          if (contrast > 0.9) seeds.push({ ...e, score: contrast - (anchor.widthRatio < 0.3 ? spacingError(anchor, x, y, r) * 0.12 : 0) });
        }
      }
    }
  }
  return distinctRims(seeds, 24, 0.7, 0.55, 0.72);
}

// Count only visible arcs. If a small part of the tire is clipped, keep
// the full denominator so the missing arc cannot increase confidence.
function contact(image: Plane, e: Ellipse, r: number) {
  const span = Math.min(2.25, Math.max(1.1, r * 0.07));
  if (r <= e.ry + 1) return 0;
  const boundX = Math.min(e.x, image.width - e.x);
  const boundY = Math.min(e.y, image.height - e.y);
  const aspect = e.rx / e.ry;
  const clipped = boundY <= r + span || boundX <= (r + span) * Math.hypot(aspect, e.shear);
  let below = 0, edge = 0, rubber = 0, visible = 0;
  for (const v of rays) {
    if (clipped) {
      const x = e.x + (v.x * aspect + e.shear * v.y) * (r + span);
      const y = e.y + v.y * (r + span);
      if (x < 0 || x >= image.width || y < 0 || y >= image.height) continue;
    }
    visible++;
    const a = sample(image, e, v, r - span), b = sample(image, e, v, r + span);
    const c = sample(image, e, v, (e.ry + r) / 2);
    const rise = Math.min(1, Math.max(0, (b - a) / (18 + a * 0.16)));
    if (v.y > 0.88) below += rise;
    edge += Math.max(rise, Math.min(1, Math.abs(a - b) / 55) * 0.45);
    rubber += Math.max(-1, Math.min(1, (105 - c) / 55));
  }
  return visible < RAYS * 0.75 ? 0 : (below * 3 + edge * 0.6 + rubber * 0.28) / RAYS;
}

function outerEdge(image: Plane, e: Ellipse, anchor: DetectedWheel, reflective = false) {
  const expected = e.ry / anchor.rimRadius * anchor.r;
  const min = Math.ceil(Math.max(expected * (reflective ? 0.92 : 0.77), e.ry + 1.5));
  const max = expected * (reflective ? 1.11 : 1.16);
  const weight = anchor.widthRatio < 0.3 ? 0.14 : 0.095;
  let edge = 0, radius = 0;
  for (let r = min; r <= max; r++) {
    const penalty = Math.abs(r - expected) / expected;
    const q = contact(image, e, r) - (reflective ? penalty : 0.75 * penalty + weight * spacingError(anchor, e.x, e.y, r));
    if (q > edge) {
      edge = q;
      radius = r;
    }
  }
  return { edge, radius };
}

function measured(image: Plane, e: Rim, r: number): DetectedWheel {
  return {
    x: e.x, y: e.y, r, rimRadius: Math.round(e.ry), widthRatio: e.rx / e.ry,
    shear: e.shear, score: e.score, hubRadius: capRadius(image, e),
  };
}

// Reflections on polished wheels can reverse the contrast partway round
// the lip. Fit the absolute edge, discounting clutter outside the rim.
const refineSteps = [0.12, 0.09, 0.065, 0.05, 0.03, 0.02, 0.012];

function polishedLip(image: Plane, e: Ellipse) {
  const { ry } = e;
  if (!fitsInImage(image, e, ry * 0.24)) return 0;
  let score = 0, clear = 0, inside = 0;
  for (const v of rays) {
    const a = sample(image, e, v, ry * 0.65), b = sample(image, e, v, ry * 0.88), c = sample(image, e, v, ry * 0.97);
    const d = sample(image, e, v, ry * 1.075), f = sample(image, e, v, ry * 1.2);
    score += Math.min(1, Math.abs(b + c - d - f) / 180) - Math.min(1, Math.abs(d - f) / 90) * 0.6;
    if (Math.min(d, f) < 55) clear++;
    if (Math.max(d, f) > 170) clear++;
    inside += Math.max(a, b);
  }
  return (score + clear * 0.25 + inside * 0.002) / RAYS;
}

function polishedWheel(image: Plane, seed: Rim, anchor: DetectedWheel) {
  let best: Rim | undefined;
  for (const dx of [-0.5, 0, 0.5]) {
    for (const dy of [-0.25, 0, 0.25]) {
      for (const scale of [1, 1.33]) {
        const start = { ...seed, rx: seed.rx * scale, x: seed.x + dx * seed.rx, y: seed.y + dy * seed.ry };
        const e = fitEllipse(image, start, polishedLip, refineSteps, 1);
        if (!best || e.score > best.score) best = e;
      }
    }
  }
  if (!best || best.score < 1.3 || !hasSpokes(image, best) || Math.abs(best.shear - (anchor.shear ?? 0)) > 0.12) return;
  // Prefer the edge supported around the circumference over a shadow
  // below the contact patch. Require a visible gap between the two rings.
  let radius = 0, strongest = 0.6 * RAYS;
  for (let r = Math.ceil(best.ry + 1.5); r <= best.ry * 1.4; r++) {
    if (!fitsInImage(image, best, r + 1.5 - best.ry)) break;
    let strength = 0;
    for (const v of rays) {
      const diff = sample(image, best, v, r - 1.5) - sample(image, best, v, r + 1.5);
      strength += Math.min(1, Math.abs(diff) / 42);
    }
    if (strength > strongest) {
      strongest = strength;
      radius = r;
    }
  }
  if (radius && Math.abs(best.ry / radius - anchor.rimRadius / anchor.r) < 0.16) return measured(image, best, radius);
}

// A blurred lip has no single sharp maximum. Pool nearby measurements
// along the axle's projected vertical direction, weighting clearer edges.
function centerOnLip(image: Plane, e: Rim): Rim {
  let sum = 0, weight = 0;
  for (let i = -4; i <= 4; i++) {
    const dy = i * e.ry * 0.035;
    const trial = { ...e, x: e.x + e.shear * dy, y: e.y + dy };
    const support = lipEdge(image, trial, 1.5) + lipEdge(image, trial, 2) + lipEdge(image, trial, 2.5);
    const w = Math.exp(3 * support);
    sum += dy * w;
    weight += w;
  }
  const shift = sum / weight;
  return { ...e, x: e.x + shift * e.shear, y: e.y + shift };
}

export function distantWheel(image: Plane, anchor: DetectedWheel) {
  const grazing = anchor.widthRatio < 0.3;
  const tilt = anchor.shear ?? 0;
  const scoreAt = (p: Plane, e: Ellipse) => {
    const scale = e.ry / anchor.rimRadius;
    const tiltError = Math.abs(e.shear - tilt);
    if (scale < (grazing ? 0.56 : 0.45) || scale > 1.06 || tiltError > (grazing ? 0.065 : 0.16) ||
        Math.abs(e.y - anchor.y) > (anchor.widthRatio > 0.55 ? 0.95 : 1.55) * anchor.r || e.rx < e.ry * 0.14) return 0;
    const aspectError = Math.abs(e.rx / e.ry - Math.max(0.14, anchor.widthRatio * scale));
    if (aspectError > 0.23) return 0;
    const face = faceContrast(p, e);
    if (face < 1) return 0;
    const { edge } = outerEdge(p, e, anchor);
    return face + edge * 0.85 - aspectError * 0.72 - tiltError * 0.5 + scale * 0.16;
  };
  const fits = distantSeeds(image, anchor).map(seed =>
    fitEllipse(image, seed, scoreAt, [0.105, 0.075, 0.05, 0.035, 0.02, 0.012], 1));
  fits.sort((a, b) => b.score - a.score);
  const e = fits[0];
  if (!e || e.score < (grazing ? 2.15 : 2.3) || !hasSpokes(image, e)) return;
  if (Math.abs(e.x - anchor.x) < 1.5 * (anchor.r * anchor.widthRatio + e.rx)) return;
  const { edge, radius } = outerEdge(image, e, anchor);
  if (!radius || edge < 0.74 || faceContrast(image, e) < (grazing ? 1.3 : 1.54)) return;
  // A nearly edge-on rim spans very few pixels. Insist on independent
  // starts converging on the same hub, plus strong spoke variation.
  if (grazing && (variation(image, e, 0.65) < 0.18 || !fits.slice(1).some(other =>
    other.score >= e.score - 0.1 && Math.abs(e.x - other.x) < e.rx && Math.abs(e.y - other.y) < e.ry * 0.23))) return;
  let bright = 0;
  for (const v of rays) if (sample(image, e, v, e.ry * 1.15) > 130) bright++;
  if (bright > RAYS * 0.2) return polishedWheel(image, e, anchor);
  if (spacingError(anchor, e.x, e.y, radius) > 2.5) return;
  const centered = !grazing && anchor.widthRatio < 0.55 ? centerOnLip(image, e) : e;
  return measured(image, centered, radius);
}

// On a bright floor the far sidewall is often washed out. Look for two
// bright metal faces with matching tilt, scale and visible ground edges.
function silverFace(image: Plane, e: Ellipse, stride = 1) {
  const { x, y, ry, rx, shear } = e;
  if (rx < Math.max(3.5, ry * 0.14) || ry < 14 || rx > ry * 0.7 || Math.abs(shear) > 0.38 ||
      Math.min(y, image.height - y) <= ry * 1.15 || Math.min(x, image.width - x) <= Math.hypot(rx, ry * shear) * 1.15) return 0;
  let score = 0, bands = 0, white = 0, inner = 0;
  for (let i = 0; i < RAYS; i += stride) {
    const v = rays[i];
    const a = sample(image, e, v, ry * 0.55), b = sample(image, e, v, ry * 0.8), c = sample(image, e, v, ry * 0.92);
    const near = (a + b + Math.max(c, b)) / 3;
    const far = Math.min(sample(image, e, v, ry * 1.04), sample(image, e, v, ry * 1.15));
    score += Math.max(-1, Math.min(1, (near - far) / 75));
    if (far < 130) bands++;
    if (near > 170) white++;
    inner += near;
  }
  return (score + bands * 0.55 + white * 0.38 + inner * 0.0025) * stride / RAYS + Math.log(ry * rx) * 0.065;
}

function silverSeeds(image: Plane) {
  const { width, height, pixels } = image;
  const side = Math.min(width, height);
  const seeds: Rim[] = [];
  for (let ry = Math.max(16, side * 0.077); ry < side * 0.27; ry *= 1.16) {
    for (const aspect of [0.18, 0.28, 0.42]) {
      const rx = ry * aspect;
      if (rx < 3.5) continue;
      for (const shear of [-0.15, 0.15]) {
        const mx = Math.ceil(Math.hypot(rx, ry * shear) * 1.15);
        const offset = Math.round(ry * 0.5) * width + Math.round(ry * 0.5 * shear);
        const stepX = Math.ceil(rx * 0.27), stepY = Math.round(ry * 0.18);
        for (let y = Math.max(Math.round(height * 0.42), Math.ceil(ry * 1.15)); y < height - ry * 1.15; y += stepY) {
          for (let x = mx; x < width - mx; x += stepX) {
            const j = y * width + x;
            if (pixels[j] < 90 || pixels[j + offset] < 130) continue;
            const e = { x: x + 0.5, y: y + 0.5, rx, ry, shear };
            const score = silverFace(image, e, 3);
            if (score > 1.93) seeds.push({ ...e, score });
          }
        }
      }
    }
  }
  return distinctRims(seeds, 18, 0.5, 0.48, 0.7);
}

export function reflectivePair(image: Plane): DetectedWheel[] {
  const fit = (seed: Rim) => fitEllipse(image, seed, (p, e) => silverFace(p, e), refineSteps, 1);
  const near = silverSeeds(image).map(fit).sort((a, b) => b.score - a.score)[0];
  if (!near || near.score < 2.58 || near.rx / near.ry > 0.44 || variation(image, near, 0.66) < 0.08) return [];
  const tire = projectedTire(image, near, 0.84);
  if (tire.score < 0.29) return [];
  const candidates: DetectedWheel[] = [];
  for (const seed of distantSeeds(image, tire)) {
    const far = fit(seed);
    const scale = far.ry / tire.rimRadius;
    if (far.score < 2 || scale < 0.45 || scale > 0.94 || Math.abs(far.shear - near.shear) > 0.09 ||
        Math.abs(far.rx / far.ry - tire.widthRatio * scale) > 0.095 || variation(image, far, 0.65) < 0.07) continue;
    if (Math.abs(far.x - near.x) < tire.r || Math.abs(far.y - near.y) > tire.r * 1.8) continue;
    const { radius, edge } = outerEdge(image, far, tire, true);
    if (edge > 0.44) candidates.push(measured(image, { ...far, score: far.score + edge }, radius));
  }
  const best = candidates.sort((a, b) => b.score - a.score)[0];
  return best ? [measured(image, near, tire.r), best] : [];
}
