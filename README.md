# Maintenance Tracker

An Expo SDK 58 app for a multi-vehicle garage, service history, mileage reminders and tire previews. It runs on Android, iOS and the web.

## Run locally

Use Node 22.18 or newer and npm. From the repository root, run

```sh
npm ci
npm run web
# or npm start for Expo
```

## Use on an iPhone

- **Home Screen.** Open [Maintenance Tracker](https://maintenance.thejumpvault.com/) in Safari, choose **Share → Add to Home Screen**, enable **Open as Web App** and tap **Add**. See [Apple’s instructions](https://support.apple.com/guide/iphone/bookmark-a-website-iph42ab2f3a7/ios). This install uses the web build.
- **Native iPhone app from Windows.** Run [Build unsigned iPhone app](.github/workflows/build-ios.yml) from GitHub Actions on the desired commit. The workflow also runs when its definition changes on main. Download the artifact within 14 days and unpack it. Compare `Get-FileHash .\MaintenanceTracker-unsigned.ipa -Algorithm SHA256` with `SHA256SUMS`. The app needs signing for your device. [Sideloadly](https://sideloadly.io/) is a third-party Windows option. Use the IPA with the phone connected and complete signing locally. [Free personal profiles expire after seven days](https://developer.apple.com/help/account/basics/about-your-developer-account).

The native app and web app have separate storage. Back up your garage before switching and retain the original photos.

## Garage and maintenance

My Garage shows your vehicles and due counts. Select a vehicle to open **Maintenance**. The **Maintenance** and **Tires** tabs stay on that vehicle. Use **Garage** to choose another one. Maintenance lets you set up a vehicle, enter mileage, record a service, correct the last reading, and add custom items. Vehicle setup uses NHTSA and EPA lookups and allows manual trim and engine entry. Lookups need a network connection.

The [default checklist](src/features/maintenance/schedule.ts) is generic. Choosing a vehicle does not load its manufacturer's service schedule. Items become due at the mileage interval or the time interval, whichever comes first. The warning window is 10% of the mileage interval up to 500 miles, or 14 days before a dated service falls due. Initial mileage estimates have no date. A dated completion starts the time calculation.

## Tires

1. Choose a vehicle, open **Tires** and add a level side or three-quarter photo. Use an angled view for wheel offset. Include the entire wheel and keep the hubs visible.
2. The app scans the photo locally for hub centers and separate rim and tire edges. The amber ring marks the rim, the green ring marks the tire and a dot marks the hub center. On saved photos, open **Align** and tap **Auto-detect** to rescan. Check the guides before saving. To place a wheel manually, tap the hub and then the outside edge. Each wheel has its own scale. Drag the hub or edge and use **Zoom in** for precise adjustments. Match the inner ring to the rim lip. Use **Photo angle** to match the apparent width and **Wheel tilt** to line up slanted rims.
3. Confirm the size printed on the tire in the photo. The factory size is an editable comparison baseline. **Edit sizes** keeps drafts separate until you save.
4. Start in **By size**. Choose **Metric** for width, aspect ratio and rim diameter (285/75R18), or **Inches** for height, width and rim diameter (35x12.50R18). All three selections are applied together and keep the exact dimensions you chose. The menus are for visualization and include combinations that may be unavailable. Use **Select by size** when entering the fitted or factory size. For quick adjustments, open **Adjust** and use **Wheel** to change the rim diameter. **Auto sidewall** adjusts the tire size to keep overall height close, rounding metric aspect ratios to five-point steps. Turn it off to keep the sidewall height as the wheel changes. **Tire height** grows or shrinks the rubber while keeping the same wheel. **Tire width** steps by 10 mm for metric sizes or half an inch for flotation sizes. Metric width changes keep the aspect ratio, so the sidewall height also changes. To see width alone, try two inch sizes of the same height. When the far shoulder is visible, the preview scales the photographed tread using section width as an estimate. Actual tread width varies by model.
5. Open **Wheels → Width & offset**. Enter the fitted wheel width in inches and signed offset in millimeters. For 18×8.5J ET35, enter 8.5 and 35. Verify the suggested outward direction in the photo. Adjust the proposed width and offset with the buttons or **Type values**. The comparison is relative to the photographed setup. The diagram uses a fixed mounting face, with the outside of the car on the right.
6. Choose **Wheels → Upload wheel** to try a product photo. Choose a single wheel on a plain or transparent background. The app removes the background on your device, locates the front lip and hub, and fits the cutout to each rim. Use **Adjust cutout** to move, resize or rotate the gold ring and **Hub position** to center the dot on the cap. Turn off **Clear gaps** if bright spokes disappear. A straight-on product photo works best. A steep view can hide spokes and leave part of the barrel visible.
7. Use **Wheels → Design & finish** to try a different finish on your wheel or choose an illustrative spoke design. Toggle **Original** and **Preview** or inspect either wheel close up. **Save build** remembers the tire and wheel choices. **Share** renders the full photo. **Reset** clears the proposal and keeps calibration and fitted dimensions.

The rim moves out by half the width increase plus the decrease in [offset](https://www.tirerack.com/upgrade-garage/what-is-wheel-offset). For the same tire the preview estimates [a 0.2-inch section width change per 0.5-inch rim width change](https://www.tirerack.com/upgrade-garage/how-do-i-check-my-tire-specs). When changing sizes it compares the nominal tire widths. Both wheels use the same setup and their own measured scale and angle. A direct side view hides lateral motion. The image limits extreme changes to keep the rim visible. The diagram and numbers still show the full estimates.

A photo cannot determine actual width, offset, fender gaps, bolt pattern or brake clearance. Verify wheel and tire specifications and measure the vehicle before buying.

## Storage and backups

Garage records live in AsyncStorage under `maintenance-tracker/v1`. Export a backup from My Garage before moving devices or clearing site data. Web downloads JSON. Native shares JSON text that can be saved as a file. Restore reads a file, validates the entire garage and asks before replacing it.

**Photos stay on the device.** The backup includes saved builds, alignment and local photo references. Keep separate copies of the original photos. If a photo is missing after restore, use **Reattach photo** and confirm alignment. Web stores photo bytes in IndexedDB. Native stores them in the app's document directory. Removing an upload keeps the local image while a saved build still uses it. After a successful garage save the app deletes photos that are no longer referenced. If a restored build is missing its wheel photo, replace it in **Wheels** and save a new build.

If loading fails, retry or restore a known good backup. A failed save shows an unsaved warning. Keep the app open while retrying. There is no cloud synchronization of garage records.

## Reminders

Set mileage and maintenance frequencies separately for each vehicle. A notification opens the relevant car. Delivery depends on device permissions, operating system limits and browser support.

- **Native** uses [Expo notifications](src/notifications.ts). Due tasks use repeating triggers. A dated upcoming task gets a warning and a follow-up, plus a reminder at the first cadence on or after the due date if needed. Mileage prompts use the last update as their anchor. Reopening the app reconciles pending notifications and renews one-shot schedules.
- **Web and installed PWA** register the [service worker](public/sw.js) independently of notifications. Revisit online once under service worker control to cache the app shell. Enable reminders from My Garage. The browser caches a snapshot of due counts, future warning dates and mileage timing. Periodic Background Sync runs where supported, on the browser's schedule.
- **Optional Web Push** uses a [separate Cloudflare Worker](push-worker/README.md) configured in [pushConfig.ts](src/pushConfig.ts). It receives the browser subscription and wake times with intervals. Vehicle identifiers, readings, service details and photos stay local. The Worker checks schedules daily at 15:00 UTC. A push requires a visible notification, so a stale wake can produce a neutral message. Test reminder checks local display only.

## Checks and release

```sh
npm run typecheck
npm test -- --runInBand
node --check public/sw.js
npm ci --prefix push-worker
npx tsc --project push-worker/tsconfig.json
npm test --prefix push-worker
(cd push-worker && npx wrangler deploy --dry-run)
npx expo export --platform all
```

[GitHub Actions](.github/workflows/deploy-web.yml) checks pull requests and main, including the worker and web export. Only main can publish the checked web artifact to GitHub Pages. Worker deployment is separate.

## Code map

- [App.tsx](App.tsx) and [shell](src/shell) handle navigation, notification taps and the garage.
- [Core](src/core) contains storage, backups, photo stores, fitment calculations and vehicle lookup clients.
- [Maintenance](src/features/maintenance) contains setup, due calculations, cadence and the checklist.
- [Wheels](src/features/wheels) contains calibration, previews, size editing, builds and sharing.
- [Web reminders](src/webNotifications.ts) manage permissions, snapshots and push registration.
