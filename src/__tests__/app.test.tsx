import React, { act } from 'react';
import { createRoot, Root } from 'test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import App from '../../App';
import { Alert } from 'react-native';
import { newVehicleRecord } from '../core/storage';
import { addNotificationResponseListener, syncAllReminders } from '../notifications';
import { syncWebReminders } from '../webNotifications';
import { deleteVehiclePhoto } from '../core/photoStore';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('../notifications', () => ({
  addNotificationResponseListener: jest.fn(() => () => {}),
  syncAllReminders: jest.fn(async () => {}),
}));
jest.mock('../webNotifications', () => ({
  registerServiceWorker: jest.fn(), requestPersistentStorage: jest.fn(),
  getInitialWebNav: () => null, addWebNotificationTapListener: () => () => {},
  syncWebReminders: jest.fn(async () => {}),
}));
jest.mock('../core/photoStore', () => ({ deleteVehiclePhoto: jest.fn(async () => {}) }));
jest.mock('../components/ui', () => ({
  Button: 'Button', Card: 'Card', Field: 'Field', CollapsibleCard: 'CollapsibleCard',
  Screen: 'Screen', SelectField: 'SelectField',
}));
jest.mock('../shell/HomeHub', () => 'HomeHub');
jest.mock('../shell/TabBar', () => 'TabBar');
jest.mock('../features/wheels/WheelsTab', () => 'WheelsTab');
jest.mock('expo-status-bar', () => ({ StatusBar: 'StatusBar' }));

const vehicle = { year: 2020, make: 'Honda', model: 'Civic', trim: 'EX', engine: '2.0' };
const cars = [newVehicleRecord({ id: 'a', vehicle, currentMileage: 12000 }),
  newVehicleRecord({ id: 'b', vehicle, currentMileage: 50000 })];
const key = 'maintenance-tracker/v1';
const garage = JSON.stringify({ vehicles: cars });
let root: Root;
const render = () => act(async () => { root.render(<App />); });
const controls = (prop: string, value: string) => root.container.queryAll((node) => node.props[prop] === value);
const press = (title: string) => act(async () => { controls('title', title)[0].props.onPress(); });
const field = () => controls('label', 'New odometer reading')[0]?.props;
const open = (vehicleId: string, kind: 'maintenance' | 'mileage') =>
  act(async () => { jest.mocked(addNotificationResponseListener).mock.calls[0][0]({ vehicleId, kind }); });

beforeEach(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  await AsyncStorage.clear();
  await AsyncStorage.setItem(key, garage);
  jest.clearAllMocks();
  root = createRoot();
});
afterEach(async () => { await act(async () => { root.unmount(); }); });

it.each(['read', 'truncated', 'unknown'])('protects saved data and reminders on startup failure (%s)', async (failure) => {
  if (failure === 'read') jest.mocked(AsyncStorage.getItem).mockRejectedValueOnce(new Error('unavailable'));
  else {
    await AsyncStorage.setItem(key, failure === 'truncated' ? '{"vehicles":' : '{"schemaVersion":99,"vehicles":[]}');
    jest.mocked(AsyncStorage.setItem).mockClear();
  }
  await render();
  expect(controls('title', 'Retry')).toHaveLength(1);
  expect(AsyncStorage.setItem).not.toHaveBeenCalled();
  expect(syncAllReminders).not.toHaveBeenCalled();
  expect(syncWebReminders).not.toHaveBeenCalled();
  if (failure === 'read') {
    await press('Retry');
    expect(syncAllReminders).toHaveBeenCalledTimes(1);
    expect(JSON.parse((await AsyncStorage.getItem(key))!).vehicles).toEqual(cars);
  }
});

it('keeps data in memory when writing an upgrade fails, then retries the same migration', async () => {
  await AsyncStorage.setItem(key, JSON.stringify({ onboarded: true, vehicle, currentMileage: 123 }));
  jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error('quota'));
  await render();
  expect(syncAllReminders).not.toHaveBeenCalled();
  expect(JSON.parse((await AsyncStorage.getItem(key))!).onboarded).toBe(true);
  await press('Retry');
  expect(JSON.parse((await AsyncStorage.getItem(key))!).vehicles[0].currentMileage).toBe(123);
  expect(syncAllReminders).toHaveBeenCalledTimes(1);
});

it('opens maintenance directly, switches tabs on the same car and clears the selection on back', async () => {
  const props = (type: string) => root.container.queryAll(node => node.type === type)[0]?.props;
  await render();
  expect(props('TabBar')).toBeUndefined();
  await act(async () => { props('HomeHub').onOpenVehicle('b'); });
  expect(props('TabBar').active).toBe('maintenance');
  expect(controls('accessibilityLabel', 'Back to garage').length).toBeGreaterThan(0);
  await act(async () => { props('TabBar').onSelect('wheels'); });
  expect(props('TabBar').active).toBe('wheels');
  expect(props('WheelsTab').selected.id).toBe('b');
  await act(async () => { props('TabBar').onSelect('maintenance'); });
  expect(props('TabBar').active).toBe('maintenance');
  await act(async () => { props('TabBar').onSelect('wheels'); });
  expect(props('WheelsTab').selected.id).toBe('b');
  await act(async () => { props('WheelsTab').onBack(); });
  expect(props('TabBar')).toBeUndefined();
  await act(async () => { props('HomeHub').onOpenVehicle('a'); });
  expect(props('TabBar').active).toBe('maintenance');
  await act(async () => { props('TabBar').onSelect('wheels'); });
  expect(props('WheelsTab').selected.id).toBe('a');
  await open('b', 'mileage');
  expect(props('TabBar').active).toBe('maintenance');
  expect(field().placeholder).toBe('50000');
});

it('waits for startup and discards drafts on a notification switch between cars', async () => {
  let resolve!: (raw: string) => void;
  jest.mocked(AsyncStorage.getItem).mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
  await render();
  await open('a', 'mileage');
  await act(async () => { resolve(garage); });
  expect(field().placeholder).toBe('12000');
  await act(async () => { field().onChangeText('12400'); });
  await open('b', 'maintenance');
  expect(field()).toBeUndefined();
  await open('b', 'mileage');
  expect(field()).toMatchObject({ value: '', placeholder: '50000' });
  await act(async () => { field().onChangeText('50500'); });
  jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error('quota'));
  await press('Save');
  expect(JSON.parse((await AsyncStorage.getItem(key))!).vehicles[1].currentMileage).toBe(50000);
  await press('Retry');
  const saved = JSON.parse((await AsyncStorage.getItem(key))!);
  expect(saved.vehicles[0].currentMileage).toBe(12000);
  expect(saved.vehicles[1].currentMileage).toBe(50500);
  expect(deleteVehiclePhoto).not.toHaveBeenCalled();
});

it('retires a vehicle photo only after its removal has been written successfully', async () => {
  const photo = {
    uri: 'idb:car-a', createdAt: new Date().toISOString(), fittedTireSize: '225/45R17',
    calibration: { imageWidth: 1000, imageHeight: 600, centerX: 250, centerY: 400, pixelsPerInch: 8, widthRatio: 0.32, shear: -0.15 },
  };
  await AsyncStorage.setItem(key, JSON.stringify({ vehicles: [{ ...cars[0], wheels: { builds: [], photo } }] }));
  await render();
  await open('a', 'maintenance');
  const confirm = jest.spyOn(Alert, 'alert').mockImplementationOnce((_title, _message, buttons) => {
    buttons?.find((b) => b.style === 'destructive')?.onPress?.();
  });
  jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error('quota'));
  await press('Remove this vehicle');
  confirm.mockRestore();
  expect(deleteVehiclePhoto).not.toHaveBeenCalled();
  await press('Retry');
  expect(deleteVehiclePhoto).toHaveBeenCalledWith(photo.uri);
});
