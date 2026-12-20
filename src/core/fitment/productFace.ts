import { rays } from './ringGeometry.ts';

// Product images often include the whole barrel. A front lip has an
// elliptical outline with another, concentric edge or spokes just inside.
// The rear of the barrel has a similar outline but little internal detail.
type Face = { x: number; y: number; rx: number; ry: number; angle: number };

// With a mounted wheel there may be no studio background. A ring of
// isolated bright fasteners against a dark lip gives a second scale cue.
export function hardware(light: Uint8Array, width: number, height: number) {
  const seen = new Uint8Array(light.length);
  const points = [];
  const max = Math.min(width, height) * 0.048;
  for (let i = 0; i < light.length; i++) {
    if (seen[i] || light[i] < 145) continue;
    const q = [i];
    seen[i] = 1;
    let left = width, right = 0, top = height, bottom = 0;
    for (let j = 0; j < q.length; j++) {
      const v = q[j], x = v % width, y = Math.floor(v / width);
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      for (const k of [v - width, v + width, v - 1, v + 1]) {
        if ((x === 0 && k === v - 1) || (x === width - 1 && k === v + 1)) continue;
        if (!seen[k] && light[k] >= 145) { seen[k] = 1; q.push(k); }
      }
    }
    const w = right - left + 1, h = bottom - top + 1;
    if (w < 3 || h < 3 || w > max || h > max || q.length < 0.4 * w * h) continue;
    const x = Math.floor((left + right) / 2), y = Math.floor((top + bottom) / 2);
    const v = y * width + x;
    if (x < w || width - x <= w || y < h || height - y <= h ||
        Math.max(light[v - w], light[v + w], light[v - h * width], light[v + h * width]) > 90) continue;
    points.push({ x, y, w, h });
  }
  if (points.length < 12 || points.length > 160) return;
  for (const p of points) {
    const group = points.filter(q => Math.abs(q.w / p.w - 1) < 0.32 && Math.abs(q.h / p.h - 1) < 0.32);
    if (group.length < 12) continue;
    const xs = group.map(q => q.x), ys = group.map(q => q.y);
    const rx = (Math.max(...xs) - Math.min(...xs)) / 2, ry = (Math.max(...ys) - Math.min(...ys)) / 2;
    const x = Math.min(...xs) + rx, y = Math.min(...ys) + ry;
    if (rx < width * 0.09 || ry < height * 0.1 || rx > ry * 1.1) continue;
    const sectors = new Set<number>();
    for (const q of group) {
      const u = (q.x - x) / rx, v = (q.y - y) / ry;
      if (Math.abs(Math.hypot(u, v) - 1) < 0.075) sectors.add(Math.floor(Math.atan2(v, u) * 6 / Math.PI));
    }
    if (sectors.size >= 10) return { x, y, rx: rx * 1.065, ry: ry * 1.065, angle: 0 };
  }
}

// A deep cap can sit off the apparent center of an angled lip. Search for
// circular cap or bore contrast, with evidence around the entire circle.
export function hubShift(light: Uint8Array, width: number, e: Face) {
  const c = Math.cos(e.angle), s = Math.sin(e.angle);
  const sample = (u: number, v: number) => light[
    Math.floor(e.y + s * u * e.rx + c * v * e.ry) * width +
    Math.floor(e.x + c * u * e.rx - s * v * e.ry)
  ];
  let best = 0.45, shift = 0;
  const steep = e.rx < e.ry * 0.72;
  const limit = steep ? 22 : 18;
  for (let i = -limit; i <= limit; i++) {
    const x = i * 0.02;
    for (let j = 5; j <= (steep ? 18 : 15); j++) {
      const r = j * 0.02;
      let score = 0;
      for (let k = 0; k < rays.length; k += 2) {
        const v = rays[k];
        const a = sample(x + v.x * (r - 0.029), v.y * (r - 0.029));
        const b = sample(x + v.x * (r + 0.029), v.y * (r + 0.029));
        score += Math.max(-1, Math.min(1, (a - b) / 18));
      }
      const confidence = Math.abs(score) * 2 / rays.length - 0.33 * Math.abs(x);
      if (confidence > best) { best = confidence; shift = x; }
    }
  }
  return Math.abs(shift) > 0.035 ? shift : 0;
}

// At steep angles the edge of a deep barrel can outscore the front lip.
// A ring of shiny fasteners between two darker bands gives a second
// measurement of the compressed axis, even on a tilted product photo.
function alignFasteners(light: Uint8Array, width: number, height: number, face: Face) {
  if (face.rx > face.ry * 0.72) return face;
  const c = Math.cos(face.angle), s = Math.sin(face.angle);
  const samples = Array.from({ length: 120 }, (_, i) => ({
    x: Math.cos(i * Math.PI / 60), y: Math.sin(i * Math.PI / 60),
  }));
  let best = face, high = 0;
  for (let i = -7; i <= 7; i++) for (let j = -4; j <= 4; j++) for (let k = -2; k <= 2; k++) {
    const a = i * 0.02 * face.rx, b = j * 0.02 * face.ry;
    const x = face.x + c * a - s * b, y = face.y + c * b + s * a, rx = face.rx * (1 + k * 0.04);
    if (x < 0 || x > width || y < 0 || y > height || rx > width) continue;
    let hits = 0, sectors = 0;
    for (let n = 0; n < samples.length; n++) {
      const ray = samples[n];
      const dx = c * ray.x * rx - s * ray.y * face.ry;
      const dy = s * ray.x * rx + c * ray.y * face.ry;
      const at = (r: number) => {
        const px = Math.floor(x + dx * r), py = Math.floor(y + dy * r);
        return px < 0 || px >= width || py < 0 || py >= height ? 255 : light[px + width * py];
      };
      if (at(0.88) > 180 && at(0.818) < 175 && at(0.942) < 175) {
        hits++;
        sectors |= 1 << Math.floor(n / 30);
      }
    }
    if (sectors === 15 && hits > high) {
      high = hits;
      best = { ...face, x, y, rx };
    }
  }
  return high >= 18 ? best : face;
}

export function productFace(width: number, height: number, mask: Uint8Array, light: Uint8Array, seed: Face) {
  const support = (e: Face, span: number) => {
    if (e.x < 0 || e.x > width || e.y < 0 || e.y > height || e.rx > width || e.ry > height ||
        e.rx < 10 || e.ry < 12 || e.rx < e.ry * 0.3 || e.rx > e.ry * 1.01 ||
        e.ry > Math.max(width, height) * 0.58) return -1;
    const cos = Math.cos(e.angle), sin = Math.sin(e.angle);
    let edge = 0, coverage = 0, detail = 0, spread = 0;
    const gap = span / e.ry;
    for (const ray of rays) {
      const dx = cos * ray.x * e.rx - sin * ray.y * e.ry;
      const dy = sin * ray.x * e.rx + cos * ray.y * e.ry;
      const index = (k: number) => {
        const x = Math.floor(e.x + dx * k), y = Math.floor(e.y + dy * k);
        return x < 0 || x >= width || y < 0 || y >= height ? -1 : x + width * y;
      };
      const inside = index(1 - gap), outside = index(1 + gap);
      if (inside < 0 || !mask[inside]) continue;
      coverage++;
      const diff = Math.abs(light[inside] - (light[outside] ?? 255));
      const strong = Math.min(1, diff / 18);
      edge += strong + (!mask[outside] ? 0.25 : 0);
      const inner = light[index(0.94)];
      detail += Math.min(1, Math.abs(inner - light[index(0.80)]) / 35);
      spread += Math.min(1, Math.abs(light[index(0.45)] - light[index(0.66)]) / 60);
    }
    return (edge + coverage * 0.45 + detail * 0.12 + spread * 0.08) / rays.length;
  };

  // A real lip has concentric grooves. Favor a gradient at the same
  // normalized radius all the way around over isolated barrel reflections.
  const concentric = (e: Face) => {
    const c = Math.cos(e.angle), s = Math.sin(e.angle);
    const rings = new Float32Array(19);
    for (const ray of rays) {
      const dx = c * ray.x * e.rx - s * ray.y * e.ry;
      const dy = s * ray.x * e.rx + c * ray.y * e.ry;
      let last = 0;
      for (let j = 0; j < rings.length; j++) {
        const k = 0.72 + j * 0.015;
        const x = Math.floor(e.x + dx * k), y = Math.floor(e.y + dy * k);
        const lum = x < 0 || x >= width ? 255 : light[y * width + x] ?? 255;
        if (j > 0) rings[j] += Math.min(1, Math.abs(lum - last) / 35);
        last = lum;
      }
    }
    rings.sort();
    return (rings[18] + rings[17] - 2 * rings[5]) / rays.length;
  };

  // Project the silhouette onto candidate barrel axes. The compressed
  // radius is unknown, but the front lip must touch one end of the product.
  const boundary: number[] = [];
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] && !(mask[i - width] && mask[i + width] && mask[i - 1] && mask[i + 1])) boundary.push(i);
  }
  const starts = [seed];
  for (let j = -6; j < 6; j++) {
    const angle = j * Math.PI / 12;
    const c = Math.cos(angle), s = Math.sin(angle);
    let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
    for (const i of boundary) {
      const x = i % width + 0.5, y = Math.floor(i / width) + 0.5;
      const u = x * c + y * s, v = y * c - x * s;
      left = Math.min(left, u);
      right = Math.max(right, u);
      top = Math.min(top, v);
      bottom = Math.max(bottom, v);
    }
    const ry = (bottom - top) / 2;
    const v = (bottom + top) / 2;
    if (ry < seed.ry * 0.6) continue;
    for (let ratio = 0.35; ratio <= 1.02; ratio += 0.05) {
      const rx = ratio * ry;
      if (rx * 2 > (right - left) * 1.06) continue;
      for (const u of [left + rx, right - rx]) {
        starts.push({ x: u * c - v * s, y: u * s + v * c, rx, ry, angle });
      }
    }
  }

  const ranked = starts.map(e => ({ e, score: support(e, e.ry * 0.045) })).sort((a, b) => b.score - a.score);
  let best = seed, high = 0;
  // Near-circular barrel outlines can fill the shortlist after browser
  // resizing. Give foreshortened faces their own refinement budget.
  const angled = ranked.filter(({ e }) => e.rx < e.ry * 0.85).slice(0, 16);
  const candidates = ranked.filter((entry, i) =>
    i < 16 || Math.abs(entry.e.angle) < 0.01 || angled.includes(entry));
  for (const start of candidates) {
    let e = start.e;
    for (const k of [0.055, 0.032, 0.02, 0.012, 0.008, 0.004, 0.002]) {
      const span = Math.max(1.25, e.ry * k * 1.5);
      let score = support(e, span);
      // A change in radius also moves the center to keep the visible
      // outer arc anchored. Scoring radius in isolation favors the barrel.
      for (const key of ['x', 'y', 'rx', 'ry', 'angle'] as const) {
        const step = key === 'angle' ? k * 2 : k * e.ry;
        const initial = e;
        for (const sign of [-1, 1]) {
          for (const anchor of key === 'rx' || key === 'ry' ? [0, 1, -1] : [0]) {
            const test = { ...initial, [key]: initial[key] + sign * step };
            if (key === 'rx') test.x += anchor * step;
            if (key === 'ry') test.y += anchor * step;
            const value = support(test, span);
            if (value > score) { e = test; score = value; }
          }
        }
      }
    }
    const score = support(e, Math.max(2, e.ry * 0.013)) + 0.5 * support(e, e.ry * 0.03) -
      0.22 * Math.abs(Math.sin(e.angle)) + 0.53 * concentric(e);
    if (score > high) { high = score; best = e; }
  }
  return { ...alignFasteners(light, width, height, best), score: high };
}
