# Wheel detector photo checks

The [photo list](wheel-references.mjs) links to four Wikimedia Commons originals and 39 [Stanford Cars](https://huggingface.co/datasets/zededa/stanford-cars) test images. It contains 74 hand-marked wheels in 37 photos, including steep angles, motion blur and partly cropped tires. Six other shots have no clear wheel face on the subject vehicle. Those help catch headlights, mirrors and badges that look circular.

## Repeat locally

1. Save the original JPEG from each source in a folder outside the repository as `<id>.jpg`. Keep leading zeros. For example, save the Ford pickup as `pickup.jpg` and the first Hummer as `000046.jpg`.
2. Install the project dependencies with `npm ci`. Use Node 22.18 or later.
3. Run `node --experimental-strip-types scripts/check-wheel-photos.mjs <folder>`. No images are uploaded. CI can run the generated scenes in Jest without downloading photos.

The detector runs before the checker looks at the reference coordinates. The checker tries no size hint, then rim-to-tire diameter ratios of 0.6, 0.7 and 0.8. A match requires all of the following at a maximum image dimension of 480 pixels.

- The hub center is within 2.5 pixels or 8% of tire radius, whichever is larger.
- Each radius is within 2 pixels or 10% of its reference, whichever is larger.
- The projected width-to-height ratio is within 0.12 of the hand estimate.

A missed wheel has no matching hub. An incorrect result includes an unexpected hub or a detected hub with a bad boundary or angle. An unexpected guide can occur in a photo with a missed wheel. Hub centers are scored separately from any decorative center cap, whose edge may be indistinct. The checker requires every one of the 74 references to match, zero incorrect guides and unchanged hub and rim geometry across hints.

## Results on this set

| Run without size hint | Aligned wheels | Missed hubs | Incorrect guides |
| --- | ---: | ---: | ---: |
| Original detector at `614dceb`, offline | 5 | 63 | 51 |
| Previous detector at `4814f55`, offline | 33 | 41 | 0 |
| Previous detector at `4814f55`, browser | 34 | 40 | 0 |
| With spoke and projected rim checks, offline | 53 | 21 | 0 |
| With spoke and projected rim checks, browser | 53 | 21 | 0 |
| With local contrast and narrow rim checks, offline | 66 | 8 | 0 |
| With local contrast and narrow rim checks, browser | 66 | 8 | 0 |
| With perspective and contact checks, offline | 74 | 0 | 0 |
| With perspective and contact checks, browser | 74 | 0 | 0 |

The offline run uses a box average for every image and checks that all 43 analysis rasters survive the native PNG encoder/decoder format without changing any pixels. It uses a JavaScript encoder for that check. The phone uses the platform encoder. Native and web readers both average medium images and let the platform resize large camera files, so device-specific interpolation can still change results. Both runs found 37 pairs at each of the four size settings. The six photos without a clear wheel face returned no guides.

The eight recovered wheels include both rims on the silver-wheeled Audi in `002016` and one wheel each in `000046`, `000047`, `000282`, `000535`, `011253` and `011254`. For a distant wheel, the first wheel provides a starting scale and angle. The second must have visible evidence for the rim and the tire edge. The bright-floor check requires both wheels to agree. Jest also checks a horizontally blurred tire clipped by the image boundary.

These are regression results on photos used during development. They do not estimate accuracy on unseen vehicles. Prefer a clear side view showing the whole tire. Dark rims, strongly foreshortened wheels, low contrast and cropped tread often need manual placement. Use the tilt control to align a slanted rim and verify the outer ring before saving.
