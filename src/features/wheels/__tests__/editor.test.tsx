import React, { act } from 'react';
import { createRoot, Root } from 'test-renderer';
import WheelsTab from '../WheelsTab';
import { newVehicleRecord } from '../../../core/storage';
import { resolvePhotoUri } from '../../../core/photoStore';

jest.mock('@react-native-async-storage/async-storage', () => ({}));
jest.mock('../../../components/ui', () => ({
  Screen: 'Screen', Button: 'Button', Card: 'Card', Field: 'Field',
}));
jest.mock('../../../core/photoStore', () => ({ resolvePhotoUri: jest.fn() }));
jest.mock('../SizePickers', () => 'SizePickers');
jest.mock('../WheelPreview', () => 'WheelPreview');
jest.mock('../CalibrateScreen', () => 'CalibrateScreen');
jest.mock('react-native', () => ({
  Platform: { OS: 'web' }, View: 'View', Modal: () => null, ScrollView: 'ScrollView',
  Text: 'Text', Pressable: 'Pressable', StyleSheet: { create: (styles: unknown) => styles },
  useWindowDimensions: () => ({ width: 390, height: 844 }),
}));

const photo = {
  uri: 'idb:photo', fittedTireSize: '225/45R17', createdAt: new Date().toISOString(),
  calibration: { imageWidth: 1000, imageHeight: 600, centerX: 230, centerY: 400, pixelsPerInch: 8 },
};
const car = newVehicleRecord({ id: 'a',
  vehicle: { year: 2020, make: 'Honda', model: 'Civic', trim: 'EX', engine: '2L' },
  wheels: { placardTireSize: '225/45R17', builds: [], photo },
});
const props = {
  selected: car, onBack: jest.fn(),
  onSetPhoto: jest.fn(), onSetPlacardSize: jest.fn(), onSetFittedSize: jest.fn(), onAddBuild: jest.fn(),
  onRemoveBuild: jest.fn(), onTrackBuild: jest.fn(),
};
let root: Root;
const fields = (type: string) => root.container.queryAll((node) => node.type === type);
const button = (title: string) => fields('Button').find((node) => node.props.title === title)!.props;
const edit = () => act(async () => {
  fields('Text').find((node) => node.children.includes('Edit sizes'))!.parent!.props.onPress();
});
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  jest.clearAllMocks();
  root = createRoot();
});
afterEach(async () => { await act(async () => { root.unmount(); }); });

it('preserves the preview through partial edits and only commits a complete size on save', async () => {
  jest.mocked(resolvePhotoUri).mockResolvedValue('blob:test');
  await act(async () => { root.render(<WheelsTab {...props} />); });
  await edit();
  await act(async () => { fields('Field')[0].props.onChangeText('225/45R'); });
  expect(fields('Field')[0].props.value).toBe('225/45R');
  expect(button('Save sizes').disabled).toBe(true);
  expect(fields('WheelPreview')[0].props.photo).toBe(photo);
  await act(async () => { button('Cancel').onPress(); });
  expect(props.onSetFittedSize).not.toHaveBeenCalled();
  await edit();
  expect(fields('Field')[0].props.value).toBe(photo.fittedTireSize);
  await act(async () => { fields('Field')[0].props.onChangeText('225/40R18'); });
  await act(async () => { button('Save sizes').onPress(); });
  expect(props.onSetFittedSize).toHaveBeenCalledWith('a', '225/40R18');
  expect(props.onSetPhoto).not.toHaveBeenCalled();
});

it('links rim and tire dimensions without changing the original photo size', async () => {
  jest.mocked(resolvePhotoUri).mockResolvedValue('blob:test');
  await act(async () => { root.render(<WheelsTab {...props} />); });
  const press = (label: string) => act(async () => {
    fields('Pressable').find((node) => node.props.accessibilityLabel === label)!.props.onPress();
  });
  const target = () => fields('WheelPreview')[0].props.proposedSize;
  await press('Increase wheel');
  expect(target()).toBe('225/40R18');
  await press('Increase tire height');
  expect(target()).toBe('225/45R18');
  await press('Auto sidewall');
  await press('Decrease wheel');
  expect(target()).toBe('225/45R17');
  await press('Increase tire width');
  expect(target()).toBe('235/45R17');
  expect(fields('Text').some((node) => node.children.includes('+10mm'))).toBe(true);
  await press('Decrease tire width');
  expect(target()).toBe('225/45R17');
  expect(props.onSetFittedSize).not.toHaveBeenCalled();
  expect(props.onSetPhoto).not.toHaveBeenCalled();
});

it('offers reattachment instead of waiting forever for a missing local photo', async () => {
  jest.mocked(resolvePhotoUri).mockResolvedValue(null);
  await act(async () => { root.render(<WheelsTab {...props} />); });
  expect(button('Reattach photo').disabled).toBe(false);
  await act(async () => { button('Reattach photo').onPress(); });
  expect(fields('CalibrateScreen')[0].props.existing).toBeUndefined();
});
