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

A missed wheel has no matching hub. An incorrect result includes an unexpected hub or a detected hub with a bad boundary or angle. An unexpected guide can occur in a photo with a missed wheel. Hub centers are scored separately from any decorative center cap, whose edge may be indistinct. The script requires all 66 previously aligned wheels and zero incorrect guides for each hint. It records the remaining eight misses by photo and wheel index so an improvement in one photo cannot mask a regression in another. It also checks that the detected hubs, rims and angles stay fixed across hints.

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

The offline run uses a box average for every image. The browser uses the app's web pixel reader, which limits canvas memory for large photos and preserves narrow highlights on smaller ones. Both runs found 30 pairs and six single wheels at each of the four size settings. The six photos without a clear wheel face returned no guides. New matches include both black Corvette rims in `004513`, the rear BMW wheel in `002911`, both dark Jeep wheels in `012248` and the tilted pair in `002018`.

The eight remaining misses include one wheel each in `000046`, `000047`, `000282`, `000535`, `011253` and `011254` and both wheels in `002016`. These include cropped tread, tiny projections, motion blur and reflections that obscure the transition from rim to tire.

These are regression results on photos used during development. They do not estimate accuracy on unseen vehicles. Prefer a clear side view showing the whole tire. Dark rims, strongly foreshortened wheels, low contrast and cropped tread often need manual placement. Use the tilt control to align a slanted rim and verify the outer ring before saving.
