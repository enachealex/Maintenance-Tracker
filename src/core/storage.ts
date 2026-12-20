import { validOptions, validUpload, validWheel } from './fitment/stance';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppData, VehicleRecord } from './types';

/**
 * Persisted-data invariants. Existing users must never lose data on an app
 * update, so treat these as fixed. `__tests__/upgrade-safety.test.ts` enforces
 * every one of them and will fail loudly if a change breaks it.
 *
 *  1. KEY never changes. Renaming it makes every existing install look empty.
 *     The v1 in the name is the storage-format lineage, not SCHEMA_VERSION —
 *     it stays put even as the schema moves on.
 *  2. Migration only ever adds. It spreads the stored object, so unknown and
 *     future fields survive; defaults are applied under the spread so a user's
 *     existing value always wins.
 *  3. New fields ship with a default backfilled in readVehicle(), never as a
 *     required field with no fallback.
 *  4. App.tsx saves immediately after loading, which means a lossy migrate() is
 *     destructive on the first launch of an update. Anything dropped is gone.
 */
const KEY = 'maintenance-tracker/v1';
const SCHEMA_VERSION = 2;

export const DEFAULT_DATA: AppData = {
  vehicles: [],
  reminderHour: 9,
  schemaVersion: SCHEMA_VERSION,
};

export function genId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export function newVehicleRecord(fields: Partial<VehicleRecord> & Pick<VehicleRecord, 'vehicle'>): VehicleRecord {
  return {
    id: genId(),
    currentMileage: 0,
    mileageUpdatedAt: null,
    tasks: {},
    mileageCadence: 'monthly',
    mileageCustomDays: 30,
    maintenanceCadence: 'weekly',
    maintenanceCustomDays: 7,
    customItems: [],
    oilType: 'synthetic-blend',
    createdAt: new Date().toISOString(),
    ...fields,
  };
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown): v is string => typeof v === 'string' && !!v.trim();
const mileage = (n: unknown): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
const positive = (n: unknown): n is number => mileage(n) && n > 0;
function date(v: unknown): boolean {
  if (!text(v) || !/^\d{4}-\d{2}-\d{2}(?:T|$)/.test(v) || !Number.isFinite(Date.parse(v))) return false;
  // Date.parse can silently roll a nonexistent day into the next month.
  const day = v.slice(0, 10);
  return new Date(day).toISOString().slice(0, 10) === day;
}
const cadence = (v: unknown) => ['daily', 'weekly', 'biweekly', 'monthly', 'custom'].includes(String(v)) && text(v);

function uniqueIds(items: unknown[]): boolean {
  const seen = new Set<string>();
  for (const item of items) {
    if (!isObject(item) || !text(item.id) || seen.has(item.id)) return false;
    seen.add(item.id);
  }
  return true;
}

function placement(p: unknown): boolean {
  return isObject(p) && Number.isFinite(p.centerX) && Number.isFinite(p.centerY) &&
    typeof p.pixelsPerInch === 'number' && Number.isFinite(p.pixelsPerInch) && p.pixelsPerInch > 0 &&
    (p.widthRatio === undefined || (typeof p.widthRatio === 'number' && p.widthRatio >= 0.14 && p.widthRatio <= 1.2)) &&
    (p.shear === undefined || (typeof p.shear === 'number' && Math.abs(p.shear) <= 0.5)) &&
    (p.hubRatio === undefined || (typeof p.hubRatio === 'number' && p.hubRatio > 0 && p.hubRatio < 0.4)) &&
    (p.lipRatio === undefined || (typeof p.lipRatio === 'number' && p.lipRatio > 0 && p.lipRatio < 1));
}

function validWheels(w: unknown): boolean {
  if (!isObject(w) || !Array.isArray(w.builds) || !uniqueIds(w.builds)) return false;
  if (w.placardTireSize !== undefined && typeof w.placardTireSize !== 'string') return false;
  if (!w.builds.every((b) => text(b.name) && text(b.tireSize) && date(b.createdAt) &&
    (b.options === undefined || validOptions(b.options)))) return false;
  const p = w.photo;
  if (p === undefined) return true;
  if (!isObject(p) || !text(p.uri) || typeof p.fittedTireSize !== 'string' || !date(p.createdAt)) return false;
  if (p.upload !== undefined && !validUpload(p.upload)) return false;
  if (p.fittedWheel !== undefined && !validWheel(p.fittedWheel)) return false;
  if (p.outward !== undefined && p.outward !== -1 && p.outward !== 1) return false;
  const c = p.calibration;
  return isObject(c) && (c.treadChecked === undefined || typeof c.treadChecked === 'boolean') &&
    placement(c) && (c.secondWheel === undefined || placement(c.secondWheel)) &&
    [c.imageWidth, c.imageHeight].every(
      (v) => typeof v === 'number' && Number.isFinite(v) && v > 0,
    );
}

// Reject the entire restore on an invalid row. Silently dropping it would also
// delete the user's good copy when they confirm a replacement.
function readVehicle(raw: unknown, index: number): VehicleRecord {
  const invalid = (field: string) => new Error(`Vehicle ${index + 1} has invalid ${field}.`);
  if (!isObject(raw) || !text(raw.id)) throw invalid('ID');
  const v = raw.vehicle;
  if (!isObject(v) || !positive(v.year) || !text(v.make) || !text(v.model) ||
      typeof v.trim !== 'string' || typeof v.engine !== 'string') throw invalid('vehicle details');
  const vehicle = { ...v, year: v.year, make: v.make, model: v.model, trim: v.trim, engine: v.engine };
  const rec = { ...newVehicleRecord({ vehicle }), ...raw, vehicle };
  if (!mileage(raw.currentMileage) || !date(rec.createdAt) ||
      (rec.mileageUpdatedAt !== null && !date(rec.mileageUpdatedAt))) throw invalid('mileage or dates');
  if (!cadence(rec.mileageCadence) || !cadence(rec.maintenanceCadence) ||
      !positive(rec.mileageCustomDays) || !positive(rec.maintenanceCustomDays) ||
      rec.mileageCustomDays > 99999 || rec.maintenanceCustomDays > 99999 ||
      !['synthetic-blend', 'full-synthetic'].includes(rec.oilType!)) throw invalid('settings');
  if (!Array.isArray(rec.customItems) || !uniqueIds(rec.customItems) ||
      !rec.customItems.every((item) => item.id.startsWith('custom-') && text(item.name) &&
        positive(item.intervalMiles) && (item.intervalMonths === undefined || positive(item.intervalMonths)) &&
        typeof item.icon === 'string' && typeof item.description === 'string')) throw invalid('custom items');
  if (!isObject(rec.tasks)) throw invalid('tasks');
  for (const [id, task] of Object.entries(rec.tasks)) {
    if (!text(id) || !isObject(task) ||
        (task.lastDoneMileage !== null && !mileage(task.lastDoneMileage)) ||
        (task.lastDoneDate !== null && !date(task.lastDoneDate)) ||
        !Array.isArray(task.history) || !task.history.every(
          (h) => isObject(h) && mileage(h.mileage) && date(h.date),
        )) throw invalid('service history');
  }
  if (rec.wheels !== undefined && !validWheels(rec.wheels)) throw invalid('tire data');
  return rec;
}

export function readGarage(raw: string): AppData {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('The garage file is incomplete or unreadable.');
  }
  if (!isObject(parsed) || ![undefined, 1, SCHEMA_VERSION].includes(parsed.schemaVersion as number)) {
    throw new Error('Unsupported garage format. Check for an app update.');
  }
  const reminderHour = parsed.reminderHour === undefined ? DEFAULT_DATA.reminderHour : parsed.reminderHour;
  if (!mileage(reminderHour) || reminderHour > 23) throw new Error('Invalid reminder hour.');
  if (Array.isArray(parsed.vehicles)) {
    const vehicles = parsed.vehicles.map(readVehicle);
    if (!uniqueIds(vehicles)) throw new Error('The backup contains duplicate vehicle IDs.');
    return { ...parsed, vehicles, reminderHour, schemaVersion: SCHEMA_VERSION };
  }
  if (parsed.vehicles === undefined && parsed.onboarded === true && parsed.schemaVersion !== 2) {
    const vehicle = readVehicle({
      id: genId(),
      vehicle: parsed.vehicle,
      currentMileage: parsed.currentMileage === undefined ? 0 : parsed.currentMileage,
      mileageUpdatedAt: parsed.mileageUpdatedAt ?? null,
      tasks: parsed.tasks === undefined ? {} : parsed.tasks,
    }, 0);
    return { vehicles: [vehicle], reminderHour, schemaVersion: SCHEMA_VERSION };
  }
  throw new Error('No recognizable Maintenance Tracker garage was found.');
}

export function parseBackup(raw: string): AppData | null {
  try {
    return readGarage(raw);
  } catch {
    return null;
  }
}

export async function loadData(): Promise<AppData> {
  const raw = await AsyncStorage.getItem(KEY);
  if (raw !== null) return readGarage(raw);
  // Native AsyncStorage.getItem also returns null for a stored empty string.
  if ((await AsyncStorage.getAllKeys()).includes(KEY)) throw new Error('Unreadable garage.');
  return { ...DEFAULT_DATA };
}

export async function saveData(data: AppData): Promise<void> {
  await AsyncStorage.setItem(KEY, JSON.stringify(data));
}

export async function resetData(): Promise<void> {
  await AsyncStorage.removeItem(KEY);
}
