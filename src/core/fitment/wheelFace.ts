import type { WheelOptions } from '../types';

type Finish = NonNullable<WheelOptions['finish']>;
const pigments: Record<Finish, number[]> = {
  silver: [0.98, 0.99, 1], graphite: [0.35, 0.38, 0.43], bronze: [0.91, 0.62, 0.33],
};

function clamp(n: number) { return Math.min(1, Math.max(0, n)); }

/** Shade in rim space, independent of the tilt, size and perspective of this wheel. */
export function paintFace(out: Uint8ClampedArray, i: number, x: number, y: number, r: number,
  options: WheelOptions, feather: number) {
  const tint = pigments[options.finish ?? 'silver'];
  const lum = (out[i] * 0.3 + out[i + 1] * 0.59 + out[i + 2] * 0.11);
  let metal = lum, mask = clamp((1 - r) / feather);
  if (!options.design) {
    // Leave dark openings and reflected highlights on the photographed wheel.
    mask *= clamp(lum / 50) * clamp((270 - lum) / 42);
    if (options.finish === 'silver') metal = Math.sqrt(lum * 255);
  } else {
    const a = Math.atan2(y, x) + Math.PI / 2;
    const pitch = Math.PI * 2 / (options.design === 'multi' ? 12 : 5);
    const theta = a - pitch * Math.round(a / pitch);
    const lateral = r * Math.sin(theta);
    const split = options.design === 'split';
    const gap = split ? Math.max(0, r - 0.26) * 0.24 : 0;
    const half = options.design === 'five' ? 0.132 - 0.033 * r : split ? 0.049 : 0.038;
    const edge = half - Math.abs(Math.abs(lateral) - gap);
    const light = 0.52 - 0.29 * y - 0.16 * x;
    // Shadowed barrel, machined rotor, outer lip and bevelled spoke faces.
    let shade = 16 + 16 * light;
    if (r < 0.72) shade = 62 + 41 * light + 7 * Math.sin(150 * r);
    if (r > 0.67 && r < 0.77) shade *= 0.68;
    const bevel = clamp((0.022 - edge) / 0.023);
    const spoke = 110 + 94 * light + 22 * Math.sin(theta * 12 + a) +
      bevel * (Math.sign(lateral) * Math.cos(a) * 95 - 34);
    const coverage = clamp(0.5 + edge / feather);
    metal = shade + (spoke - shade) * coverage;
    if (r > 0.855) {
      const depth = (r - 0.855) / 0.145;
      metal = 65 + 100 * light + 64 * Math.sin(depth * 9 - 1.2) + 32 * Math.cos(a * 2);
      if (r > 0.968) metal *= 0.48;
    }
    if (r < 0.29) {
      // Illustrative center cap and recessed hardware. No bolt pattern is inferred.
      const lug = a - 2 * Math.PI / 5 * Math.round(a * 5 / (2 * Math.PI));
      const d = Math.hypot(r * Math.sin(lug), r * Math.cos(lug) - 0.205);
      metal = 145 + 52 * light - 65 * r;
      if (d < 0.052) metal = d < 0.029 ? 105 + 80 * Math.cos(lug * 10) : 27;
      if (r < 0.13) metal = r > 0.109 ? 56 : 104 - y * 310;
    }
    // Retain some of the illumination and shadow from this specific photo.
    metal *= 0.73 + lum * 0.0019;
    if (r > 0.29 && r < 0.855 && !coverage) {
      out[i] = out[i + 1] = out[i + 2] = metal;
      return;
    }
  }
  const highlight = clamp((metal - 192) / 65);
  for (let c = 0; c < 3; c++) {
    const color = metal * (tint[c] + (1 - tint[c]) * highlight);
    out[i + c] += (color - out[i + c]) * mask;
  }
}
