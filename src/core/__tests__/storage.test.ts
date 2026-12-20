import { newVehicleRecord, parseBackup } from '../storage';
import { Vehicle } from '../types';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const vehicle: Vehicle = {
  year: 2020,
  make: 'Honda',
  model: 'Civic',
  trim: 'Sport',
  engine: '2.0L 4-cyl',
};

describe('newVehicleRecord', () => {
  it('fills defaults, including Synthetic Blend oil', () => {
    const rec = newVehicleRecord({ vehicle });
    expect(rec.oilType).toBe('synthetic-blend');
    expect(rec.mileageCadence).toBe('monthly');
    expect(rec.maintenanceCadence).toBe('weekly');
    expect(rec.customItems).toEqual([]);
    expect(rec.id).toBeTruthy();
  });
});

describe('parseBackup', () => {
  it('round-trips current-shape data', () => {
    const rec = newVehicleRecord({ vehicle, currentMileage: 30_000 });
    const raw = JSON.stringify({ vehicles: [rec], reminderHour: 9, schemaVersion: 2 });
    const parsed = parseBackup(raw)!;
    expect(parsed.vehicles).toHaveLength(1);
    expect(parsed.vehicles[0].vehicle.make).toBe('Honda');
    expect(parsed.vehicles[0].currentMileage).toBe(30_000);
  });

  it('round-trips local wheel crops and rejects decoded pixels or remote image references', () => {
    const upload = { uri: 'idb:rim-123', x: 0.48, y: 0.5, rx: 0.35, ry: 0.43, cleanup: false };
    const createdAt = new Date().toISOString();
    const photo = { uri: 'idb:car', upload, createdAt, fittedTireSize: '285/75R18',
      calibration: { centerX: 100, centerY: 100, pixelsPerInch: 5, imageWidth: 350, imageHeight: 200, treadChecked: true } };
    const build = { id: 'one', name: 'Trail', tireSize: '315/70R18', options: { upload }, createdAt };
    const wheels = { photo, builds: [build] };
    const backup = (options: object) => JSON.stringify({ vehicles: [newVehicleRecord({ vehicle,
      wheels: { photo, builds: [{ ...build, options }] } })] });
    expect(parseBackup(backup({ upload }))?.vehicles[0].wheels).toEqual(wheels);
    expect(parseBackup(backup({ upload, face: { data: [0, 1, 2, 255] } }))).toBeNull();
    expect(parseBackup(backup({ upload: { ...upload, uri: 'https://example.org/a.png' } }))).toBeNull();
  });

  it('fills new defaults into vehicles saved before those fields existed', () => {
    const old = { id: 'v1', vehicle, currentMileage: 10_000, tasks: {} };
    const parsed = parseBackup(JSON.stringify({ vehicles: [old], reminderHour: 9 }))!;
    expect(parsed.vehicles[0].mileageCadence).toBe('monthly');
    expect(parsed.vehicles[0].mileageCustomDays).toBe(30);
    expect(parsed.vehicles[0].oilType).toBe('synthetic-blend');
    expect(parsed.vehicles[0].maintenanceCadence).toBe('weekly');
    expect(parsed.vehicles[0].customItems).toEqual([]);
  });

  it('migrates the v1 single-vehicle shape', () => {
    const v1 = {
      onboarded: true,
      vehicle,
      currentMileage: 55_000,
      mileageUpdatedAt: '2026-01-01T00:00:00.000Z',
      tasks: {},
      reminderHour: 8,
    };
    const parsed = parseBackup(JSON.stringify(v1))!;
    expect(parsed.vehicles).toHaveLength(1);
    expect(parsed.vehicles[0].currentMileage).toBe(55_000);
    expect(parsed.reminderHour).toBe(8);
  });

  it('rejects the entire file if even one vehicle is malformed', () => {
    const good = newVehicleRecord({ vehicle });
    const raw = JSON.stringify({ vehicles: [good, null, { id: 42 }, { id: 'x' }], reminderHour: 9 });
    expect(parseBackup(raw)).toBeNull();
  });

  it.each([
    { mileageCadence: 'sometimes' }, { mileageCustomDays: -1 }, { oilType: 'unknown' },
    { tasks: { oil: { history: 'missing' } } }, { tasks: null }, { currentMileage: '100' },
    { wheels: { builds: null } }, { customItems: [null] }, { mileageUpdatedAt: 'last year' },
    { mileageUpdatedAt: '2026-02-30' }, { mileageCustomDays: Number.MAX_SAFE_INTEGER },
  ])('rejects invalid fields %j', (fields) => {
    expect(parseBackup(JSON.stringify({ vehicles: [{ ...newVehicleRecord({ vehicle }), ...fields }] }))).toBeNull();
  });

  it('rejects repeated IDs and backfills absent task maps', () => {
    const car = { id: 'a', vehicle, currentMileage: 100 };
    expect(parseBackup(JSON.stringify({ vehicles: [car, car] }))).toBeNull();
    expect(parseBackup(JSON.stringify({ vehicles: [car] }))?.vehicles[0].tasks).toEqual({});
  });

  it('rejects non-backup JSON and non-JSON', () => {
    expect(parseBackup('{"totally":"unrelated"}')).toBeNull();
    expect(parseBackup('not json at all')).toBeNull();
    expect(parseBackup('[]')).toBeNull();
  });
});
