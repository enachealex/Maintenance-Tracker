import type { ImageDataLike } from '../../core/fitment';

/** Average medium photos ourselves. Leave large camera files to the platform decoder. */
export function useSourcePixels(width: number, height: number, maxEdge: number) {
  const edge = Math.max(width, height);
  return edge > maxEdge && edge <= 3 * maxEdge && width * height <= 1_500_000;
}

// When the input is only slightly larger than the analysis grid, canvas
// interpolation can erase a one-pixel lip. Count each source pixel once.
// The fourth accumulator holds the bin size. Detection ignores alpha.
export function averagePixels({ width: w, height: h, data: original }: ImageDataLike, maxEdge: number) {
  const scale = Math.min(1, maxEdge / Math.max(w, h));
  const width = Math.max(1, Math.round(w * scale)), height = Math.max(1, Math.round(h * scale));
  const data = new Uint8ClampedArray(width * height * 4);
  const sums = new Uint32Array(data.length);
  for (let y = 0; y < h; y++) {
    const row = Math.floor((y + 0.5) * height / h) * width;
    for (let x = 0; x < w; x++) {
      const i = (row + Math.floor((x + 0.5) * width / w)) * 4;
      const j = (y * w + x) * 4;
      sums[i] += original[j];
      sums[i + 1] += original[j + 1];
      sums[i + 2] += original[j + 2];
      sums[i + 3]++;
    }
  }
  for (let i = 0; i < data.length; i += 4) {
    for (let k = i; k < i + 3; k++) data[k] = sums[k] / sums[i + 3];
    data[i + 3] = 255;
  }
  return { width, height, data };
}
