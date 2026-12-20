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

## Aftermarket wheel uploads

To repeat the product checks, save each linked photo below as `<name>.png` in a separate local folder. Use 8-bit RGBA, preserve transparency and aspect ratio, and scale the longest edge to 720 pixels. Run `node --experimental-strip-types scripts/check-wheel-uploads.mjs <folder>`. The script reads only local files. When testing mobile web changes, run a second pass with PNGs produced by the browser’s canvas resize. Verify that the tilted Vision wheel still picks the angled face over the round barrel.

- Enkei RPF1 · [BK-131](https://enkei.com/wp-content/uploads/2019/12/ENKEI-RPF1-BK-131-WEB.jpg), [BK-132](https://enkei.com/wp-content/uploads/2019/12/ENKEI-RPF1-BK-132-WEB.jpg), [SP-143](https://enkei.com/wp-content/uploads/2019/12/ENKEI-RPF1-SP-143-WEB.jpg), [SP-144](https://enkei.com/wp-content/uploads/2019/12/ENKEI-RPF1-SP-144-WEB.jpg), [SBC-125](https://enkei.com/wp-content/uploads/2019/12/ENKEI-RPF1-SBC-125-WEB.jpg), [SBC-126](https://enkei.com/wp-content/uploads/2019/12/ENKEI-RPF1-SBC-126-WEB.jpg)
- Dirty Life DT-1 · [dirty1](https://images.squarespace-cdn.com/content/v1/591ddf011b10e33d96abaa5f/1546908997838-XF1O5FB3UOPNNK0B2RPA/DIRTYLIFE9303MB1.png), [dirty2](https://images.squarespace-cdn.com/content/v1/591ddf011b10e33d96abaa5f/1546908995965-7J64ARPRYXOYBU64VIJL/DIRTYLIFE9303MB2.png), [dirty3](https://images.squarespace-cdn.com/content/v1/591ddf011b10e33d96abaa5f/1546908998669-U32B8A52Q341P4FJ0CHC/DIRTYLIFE9303MB3.png)
- Method MR305 from ExtremeTerrain · [method](https://www.extremeterrain.com/image/method-race-2005tacoma-mr305-nv-matte-black-6-lug-wheel-18x9-12mm-offset-mr30589060512n.TT6887G05.jpg), [method1](https://www.extremeterrain.com/image/R174022_alt1.jpg), [method2](https://www.extremeterrain.com/image/R174022_alt2.jpg), [method3](https://www.extremeterrain.com/image/R174022_alt3.jpg)
- Vision Turbine · [vision1](https://storage.googleapis.com/autosync-wheels/webp/Vision/353_Turbine-MB_Matte_Black_6-lug_353-8983mb18_0001.webp), [vision2](https://storage.googleapis.com/autosync-wheels/webp/Vision/353_Turbine-MB_Matte_Black_6-lug_353-8983mb18_0002.webp), [vision3](https://storage.googleapis.com/autosync-wheels/webp/Vision/353_Turbine-MB_Matte_Black_6-lug_353-8983mb18_0003.webp)

These are regression baselines from visual review. Crop center and radius tolerances are 3% of the image dimensions, hub tolerance is 4%, and the angle tolerance is about 7°. The check measures how much of the inside of the rim is transparent. A mounted wheel or a steep view can have no visible background between spokes. Review the composite as well, especially for those examples. A single image cannot reveal spokes hidden by a center cap or the inside of a deep barrel.
