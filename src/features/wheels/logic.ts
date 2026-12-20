import { genId } from '../../core/storage';
import { VehicleRecord, WheelBuild, WheelSetup, VehiclePhoto, WheelOptions } from '../../core/types';
import { geometryOf, parseTireSize, TireSize } from '../../core/fitment';

/**
 * Wheels-tab state transitions.
 *
 * Pure functions over VehicleRecord, matching how features/maintenance/logic.ts
 * works. `wheels` stays undefined until the user actually uses the feature, so
 * a record that has never seen the Wheels tab is byte-identical to one saved
 * before it existed — see the upgrade-safety suite.
 */

const EMPTY: WheelSetup = { builds: [] };

export function wheelsOf(rec: VehicleRecord): WheelSetup {
  return rec.wheels ?? EMPTY;
}

/** The size the compositor calibrates against: what is fitted right now. */
export function fittedSizeOf(rec: VehicleRecord): string | null {
  const w = wheelsOf(rec);
  return w.photo?.fittedTireSize ?? w.placardTireSize ?? null;
}

export function setPlacardSize(rec: VehicleRecord, size: string): VehicleRecord {
  return { ...rec, wheels: { ...wheelsOf(rec), placardTireSize: size.trim() } };
}

export function setPhoto(rec: VehicleRecord, photo: VehiclePhoto): VehicleRecord {
  return { ...rec, wheels: { ...wheelsOf(rec), photo } };
}

export function clearPhoto(rec: VehicleRecord): VehicleRecord {
  const { photo, ...rest } = wheelsOf(rec);
  return { ...rec, wheels: { ...rest, builds: rest.builds ?? [] } };
}

export function addBuild(rec: VehicleRecord, tireSize: string, name?: string, options?: WheelOptions): VehicleRecord {
  const w = wheelsOf(rec);
  const trimmed = tireSize.trim();
  const build: WheelBuild = {
    id: genId(),
    name: name?.trim() || trimmed,
    tireSize: trimmed,
    ...(options && { options }),
    createdAt: new Date().toISOString(),
  };
  return { ...rec, wheels: { ...w, builds: [...w.builds, build] } };
}

export function removeBuild(rec: VehicleRecord, buildId: string): VehicleRecord {
  const w = wheelsOf(rec);
  return { ...rec, wheels: { ...w, builds: w.builds.filter((b) => b.id !== buildId) } };
}

/**
 * Correct the size recorded as fitted in the photo. The traced circle in
 * the photo is a fixed physical measurement; only its interpretation changes,
 * so pixelsPerInch rescales by the ratio of the old size's overall diameter
 * to the new size's overall diameter. Without a photo this just records the
 * placard.
 */
export function setFittedSize(rec: VehicleRecord, size: string): VehicleRecord {
  const trimmed = size.trim();
  const w = wheelsOf(rec);
  if (!w.photo) return setPlacardSize(rec, trimmed);

  const cal = w.photo.calibration;
  const oldParsed = parseTireSize(w.photo.fittedTireSize);
  const newParsed = parseTireSize(trimmed);
  if (!newParsed || !isUsableSize(trimmed)) return rec;
  const ratio = oldParsed ? geometryOf(oldParsed).overallDiameterIn / geometryOf(newParsed).overallDiameterIn : 1;
  const nextCal = {
    ...cal,
    pixelsPerInch: cal.pixelsPerInch * ratio,
    ...(cal.secondWheel && {
      secondWheel: { ...cal.secondWheel, pixelsPerInch: cal.secondWheel.pixelsPerInch * ratio },
    }),
  };
  return {
    ...rec,
    wheels: { ...w, photo: { ...w.photo, fittedTireSize: trimmed, calibration: nextCal } },
  };
}

/** Reject partial numbers such as R1 while typing, or a rim larger than its tire. */
export function isUsableSize(raw: string): boolean {
  const value = parseTireSize(raw);
  return !!value && value.rimDiameterIn >= 10 && value.rimDiameterIn <= 36 &&
    value.sectionWidthMm > 0 && geometryOf(value).sidewallMm > 18;
}

/** True when there is enough to render: a calibrated photo and a fitted size. */
export function canVisualize(rec: VehicleRecord): boolean {
  const photo = wheelsOf(rec).photo;
  return !!photo && photo.calibration.pixelsPerInch > 0 && isUsableSize(photo.fittedTireSize);
}

/**
 * Sizes worth suggesting alongside a fitted size: the same tire a wheel size up
 * and down, keeping overall diameter as close as possible. This is the "what
 * should I shop for" shortcut — plus-one and minus-one are what people actually
 * consider.
 */
export function suggestedSizes(fitted: string): string[] {
  const size = parseTireSize(fitted);
  if (!size || size.kind !== 'metric') return [];
  const out: string[] = [];
  for (const step of [-1, 1]) {
    const rim = size.rimDiameterIn + step;
    if (rim < 10 || rim > 30) continue;
    // Each inch of rim adds 25.4mm of diameter, which must come out of two
    // sidewalls — so the aspect ratio moves by 25.4 / 2 / sectionWidth.
    const aspectShift = (25.4 / 2 / size.sectionWidthMm) * 100;
    const aspect = Math.round((size.aspectRatio - step * aspectShift) / 5) * 5;
    if (aspect < 25 || aspect > 85) continue;
    out.push(`${size.sectionWidthMm}/${aspect}R${rim}`);
  }
  return out;
}

/** Change the bead diameter. With auto sizing, aim for the same outside
 * diameter and round the sidewall to the nearest five aspect points. */
export function resizeWheel(size: TireSize, rim: number, auto: boolean): string | null {
  if (!Number.isFinite(rim) || rim < 10 || rim > 36) return null;
  const diameter = geometryOf(size).overallDiameterIn;
  if (size.kind === 'flotation') {
    const outer = auto ? diameter : diameter + rim - size.rimDiameterIn;
    return flotationSize(size, outer, rim);
  }
  const aspect = auto
    ? Math.round(((diameter - rim) * 25.4 * 50 / size.sectionWidthMm) / 5) * 5
    : size.aspectRatio;
  const result = `${size.sectionWidthMm}/${Math.max(20, Math.min(85, aspect))}R${rim}`;
  return isUsableSize(result) ? result : null;
}

function flotationSize(size: TireSize, diameter: number, rim: number): string | null {
  const result = `${Number(diameter.toFixed(2))}x${(size.sectionWidthMm / 25.4).toFixed(2)}R${rim}`;
  return isUsableSize(result) ? result : null;
}

/** Increasing tire height leaves the metal wheel alone. */
export function resizeTire(size: TireSize, step: -1 | 1): string | null {
  if (size.kind === 'flotation') {
    return flotationSize(size, geometryOf(size).overallDiameterIn + step, size.rimDiameterIn);
  }
  const result = stepTireSize(size.raw, 'aspect', step);
  return result && isUsableSize(result) ? result : null;
}

/** Metric aspect ratio stays fixed. Flotation sizes specify height independently. */
export function resizeWidth(size: TireSize, step: -1 | 1): string | null {
  if (size.kind === 'flotation') {
    const sectionWidthMm = size.sectionWidthMm + step * 12.7;
    if (sectionWidthMm < 4 * 25.4 || sectionWidthMm > 24 * 25.4) return null;
    return flotationSize({ ...size, sectionWidthMm }, geometryOf(size).overallDiameterIn, size.rimDiameterIn);
  }
  const result = stepTireSize(size.raw, 'width', step);
  return result && isUsableSize(result) ? result : null;
}

/** The dimension a stepper adjusts. */
export type SizeField = 'width' | 'aspect' | 'rim';

/**
 * Step one dimension of a metric size by the increment the industry actually
 * sells: widths in 10mm, aspect ratios in 5, wheels in whole inches. Clamped to
 * the plausible range rather than allowed to run off into nonsense.
 *
 * When `current` is unreadable (or empty), stepping starts from `fallback` —
 * so the first tap on a stepper turns the fitted size into the working size
 * instead of doing nothing.
 *
 * Returns null when there is nothing to step: no readable base, a flotation
 * size (whose dimensions do not move in these increments), or a step that
 * would leave the plausible range.
 */
export function stepTireSize(
  current: string,
  field: SizeField,
  direction: 1 | -1,
  fallback?: string,
): string | null {
  const base = parseTireSize(current) ?? (fallback ? parseTireSize(fallback) : null);
  if (!base || base.kind !== 'metric') return null;

  let { sectionWidthMm, aspectRatio, rimDiameterIn } = base;
  if (field === 'width') sectionWidthMm += 10 * direction;
  if (field === 'aspect') aspectRatio += 5 * direction;
  if (field === 'rim') rimDiameterIn += 1 * direction;

  if (sectionWidthMm < 105 || sectionWidthMm > 405) return null;
  if (aspectRatio < 20 || aspectRatio > 85) return null;
  if (rimDiameterIn < 10 || rimDiameterIn > 30) return null;

  // Plain string rather than formatTireSize: steppers describe a size being
  // browsed, so carrying over the base size's load/speed markings would claim
  // ratings the new size was never checked against.
  return `${sectionWidthMm}/${aspectRatio}R${rimDiameterIn}`;
}
