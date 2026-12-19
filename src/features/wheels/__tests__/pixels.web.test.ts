import { averagePixels, useSourcePixels } from '../analysisPixels';

it('keeps medium photos for averaging and bounds native decoding of camera photos', () => {
  expect(useSourcePixels(480, 320, 480)).toBe(false);
  expect(useSourcePixels(640, 960, 480)).toBe(true);
  expect(useSourcePixels(1440, 900, 480)).toBe(true);
  expect(useSourcePixels(1440, 1440, 480)).toBe(false);
  expect(useSourcePixels(4032, 3024, 480)).toBe(false);
});

it('preserves narrow highlights and includes the last column at non-integer scale', () => {
  const data = new Uint8ClampedArray(5 * 2 * 4);
  for (const i of [0, 2, 4, 5, 7, 9]) data[i * 4] = 240;
  const image = averagePixels({ width: 5, height: 2, data }, 3);
  expect([image.width, image.height]).toEqual([3, 1]);
  expect(Array.from(image.data)).toEqual([120, 0, 0, 255, 240, 0, 0, 255, 120, 0, 0, 255]);
});
