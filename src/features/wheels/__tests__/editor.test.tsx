import React, { act } from 'react';
import { Platform } from 'react-native';
import { createRoot, Root } from 'test-renderer';
import { shareBuild } from '../shareBuild';
import WheelsTab from '../WheelsTab';
import { newVehicleRecord } from '../../../core/storage';
import { launchImageLibraryAsync } from 'expo-image-picker';
import { loadPreviewRaster } from '../pixels';
import { persistWheelSource, resolvePhotoUri } from '../../../core/photoStore';

jest.mock('@react-native-async-storage/async-storage', () => ({}));
jest.mock('../../../components/ui', () => ({
  Screen: 'Screen', Button: 'Button', Card: 'Card', Field: 'Field',
}));
jest.mock('../../../core/photoStore', () => ({ resolvePhotoUri: jest.fn(), persistWheelSource: jest.fn() }));
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock('../pixels', () => ({ loadPreviewRaster: jest.fn() }));
jest.mock('../shareBuild', () => ({ shareBuild: jest.fn() }));
jest.mock('../WheelPreview', () => 'WheelPreview');
jest.mock('../CalibrateScreen', () => 'CalibrateScreen');
jest.mock('react-native', () => ({
  Platform: { OS: 'web' }, View: 'View', Image: 'Image', Modal: ({ visible, children }: { visible: boolean; children: React.ReactNode }) => visible ? children : null,
  ScrollView: 'ScrollView',
  TextInput: 'TextInput', Text: 'Text', Pressable: 'Pressable', StyleSheet: { create: (styles: unknown) => styles },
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

it('selects exact metric sizes and switches to inch sizing without applying partial choices', async () => {
  jest.mocked(resolvePhotoUri).mockResolvedValue('blob:test');
  const selected = { ...car, wheels: { ...car.wheels!, photo: { ...photo, fittedTireSize: '285/75R18' } } };
  await act(async () => { root.render(<WheelsTab {...props} selected={selected} />); });
  const choose = (index: number, n: number) => act(async () => {
    const select = fields('select')[index];
    expect(select.children.some(v => typeof v !== 'string' && v.props.value === n)).toBe(true);
    select.props.onChange({ target: { value: String(n) } });
  });
  const target = () => fields('WheelPreview')[0].props.proposedSize;
  expect(fields('select').map(t => t.props.value)).toEqual([285, 75, 18]);
  await choose(0, 355);
  expect(target()).toBe('355/75R18');
  await choose(1, 60);
  await choose(2, 20);
  expect(target()).toBe('355/60R20');
  await act(async () => { fields('Text').find(n => n.children.includes('Inches'))!.parent!.props.onPress(); });
  await choose(0, 35);
  expect(target()).toBe('355/60R20');
  await choose(1, 12.5);
  expect(target()).toBe('35x12.50R20');
  await act(async () => { fields('Text').find(n => n.children.includes('Reset'))!.parent!.props.onPress(); });
  expect(fields('select').map(t => t.props.value)).toEqual([285, 75, 18]);
  expect(target()).toBeNull();
  await act(async () => { fields('Text').find(n => n.children.includes('Inches'))!.parent!.props.onPress(); });
  await choose(0, 35);
  await act(async () => { fields('Text').find(n => n.children.includes('Reset'))!.parent!.props.onPress(); });
  expect(fields('select').map(t => t.props.value)).toEqual([285, 75, 18]);
  expect(props.onSetFittedSize).not.toHaveBeenCalled();
});

it('opens and dismisses a native size list and applies a selection to the preview', async () => {
  const platform = jest.replaceProperty(Platform, 'OS', 'ios');
  try {
    jest.mocked(resolvePhotoUri).mockResolvedValue('blob:test');
    await act(async () => { root.render(<WheelsTab {...props} />); });
    const open = () => act(async () => {
      fields('Pressable').find(n => n.props.accessibilityLabel === 'Width (mm)')!.props.onPress();
    });
    const press = (label: string) => act(async () => {
      fields('Text').find(n => n.children.includes(label))!.parent!.props.onPress();
    });
    await open();
    await press('Cancel');
    expect(fields('WheelPreview')[0].props.proposedSize).toBeNull();
    await open();
    await press('245');
    expect(fields('WheelPreview')[0].props.proposedSize).toBe('245/45R17');
    expect(fields('Pressable').some(n => n.props.accessibilityLabel === 'Close choices')).toBe(false);
  } finally {
    platform.restore();
  }
});

it('links rim and tire dimensions without changing the original photo size', async () => {
  jest.mocked(resolvePhotoUri).mockResolvedValue('blob:test');
  await act(async () => { root.render(<WheelsTab {...props} />); });
  const press = (label: string) => act(async () => {
    fields('Pressable').find((node) => node.props.accessibilityLabel === label)!.props.onPress();
  });
  const target = () => fields('WheelPreview')[0].props.proposedSize;
  await act(async () => { fields('Text').find(n => n.children.includes('Adjust'))!.parent!.props.onPress(); });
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

it('saves the fitted dimensions separately and restores the same wheel-only proposal for sharing', async () => {
  jest.mocked(resolvePhotoUri).mockResolvedValue('blob:test');
  jest.mocked(shareBuild).mockResolvedValue('shared');
  await act(async () => { root.render(<WheelsTab {...props} />); });
  const press = (name: string) => act(async () => {
    fields('Pressable').find(n => n.props.accessibilityLabel === name ||
      n.children.some(child => typeof child !== 'string' && child.children.includes(name)))!.props.onPress();
  });
  await press('Wheels');
  expect(button('Save fitted wheel').disabled).toBe(true);
  await act(async () => {
    fields('TextInput')[0].props.onChangeText('8,5');
    fields('TextInput')[1].props.onChangeText('12');
  });
  await press('Change offset sign');
  await act(async () => { button('Save fitted wheel').onPress(); });
  const saved = props.onSetPhoto.mock.calls[0][1];
  expect(saved.fittedWheel).toEqual({ widthIn: 8.5, offsetMm: -12 });
  const selected = { ...car, wheels: { ...car.wheels!, photo: saved } };
  await act(async () => { root.render(<WheelsTab {...props} selected={selected} />); });
  await press('Increase wheel width');
  await press('Decrease offset (mm)');
  await press('Design & finish');
  await press('Split 5');
  await press('Bronze');
  const options = { wheel: { widthIn: 9, offsetMm: -17 }, design: 'split', finish: 'bronze' } as const;
  expect(fields('WheelPreview')[0].props.options).toEqual(options);
  await act(async () => { button('💾 Save build').onPress(); });
  expect(props.onAddBuild).toHaveBeenCalledWith('a', photo.fittedTireSize, options);
  await press('Reset');
  expect(fields('WheelPreview')[0].props.proposedSize).toBeNull();
  const build = { id: 'test', name: 'Summer', tireSize: photo.fittedTireSize, options, createdAt: photo.createdAt };
  await act(async () => { root.render(<WheelsTab {...props} selected={{ ...selected,
    wheels: { ...selected.wheels, builds: [build] } }} />); });
  await press('Preview saved build Summer 9" ET-17 · Split 5 · Bronze');
  expect(fields('WheelPreview')[0].props.options).toEqual(options);
  await act(async () => { await button('📤 Share').onPress(); });
  expect(shareBuild).toHaveBeenCalledWith(saved, photo.fittedTireSize, options);
});

it('imports a wheel, switches sizes and saves only a crop and a local key', async () => {
  jest.mocked(resolvePhotoUri).mockResolvedValue('blob:test');
  jest.mocked(persistWheelSource).mockResolvedValue('idb:rim-123');
  jest.mocked(launchImageLibraryAsync).mockResolvedValueOnce({ canceled: true, assets: null })
    .mockResolvedValue({ canceled: false, assets: [{ uri: 'blob:picked', width: 64, height: 64 }] });
  const data = new Uint8ClampedArray(64 * 64 * 4);
  for (let j = 0; j < 64 * 64; j++) {
    if (Math.hypot(j % 64 - 32, Math.floor(j / 64) - 32) <= 24) data.set([222, 89, 20, 255], j * 4);
  }
  jest.mocked(loadPreviewRaster).mockResolvedValue({ width: 64, height: 64, data });
  const press = (label: string) => act(async () => {
    fields('Pressable').find(n => n.props.accessibilityLabel === label ||
      n.children.some(child => typeof child !== 'string' && child.children.includes(label)))!.props.onPress();
  });
  await act(async () => { root.render(<WheelsTab {...props} />); });
  await press('Wheels');
  await act(async () => { await button('Upload wheel').onPress(); });
  expect(props.onSetPhoto).not.toHaveBeenCalled();
  await act(async () => { await button('Upload wheel').onPress(); });
  const saved = props.onSetPhoto.mock.calls[0][1];
  expect(saved.upload.uri).toEqual('idb:rim-123');
  expect(persistWheelSource).toHaveBeenCalledTimes(1);
  const selected = { ...car, wheels: { ...car.wheels!, photo: saved } };
  await act(async () => { root.render(<WheelsTab {...props} selected={selected} />); });
  await press('Adjust cutout');
  await press('Increase crop width');
  await press('Increase crop angle');
  await press('Decrease hub position');
  await press('Adjust');
  await press('Increase tire height');
  const preview = fields('WheelPreview')[0].props;
  expect(preview.proposedSize).toEqual('225/50R17');
  expect(preview.options.face.data.length).toBeGreaterThan(0);
  await act(async () => { button('💾 Save build').onPress(); });
  const options = props.onAddBuild.mock.calls[0][2];
  expect(options).not.toHaveProperty('face');
  expect(options.upload.rx).toBeGreaterThan(saved.upload.rx);
  expect(options.upload.angle).toBeCloseTo(Math.PI / 90);
  expect(options.upload.shift).toBeCloseTo(-0.02);
  await act(async () => { await button('📤 Share').onPress(); });
  expect(shareBuild).toHaveBeenCalledWith(saved, '225/50R17', preview.options);
  await press('Wheels');
  await press('Design & finish');
  await press('Multi');
  expect(fields('WheelPreview')[0].props.options.upload).toBeUndefined();
  await press('Use upload');
  expect(fields('WheelPreview')[0].props.options.design).toBeUndefined();
  await press('Remove upload');
  expect(props.onSetPhoto.mock.calls.at(-1)![1].upload).toBeUndefined();
});

it.each([true, false])('restores an uploaded build when the wheel is available (%s)', async available => {
  const upload = { uri: 'idb:rim-321', x: 0.5, y: 0.5, rx: 0.5, ry: 0.5, cleanup: true };
  const build = { id: 'test', name: 'Winter', tireSize: '245/45R17', options: { upload }, createdAt: photo.createdAt };
  const selected = { ...car, wheels: { ...car.wheels!, builds: [build] } };
  jest.mocked(resolvePhotoUri).mockImplementation(async key => !available && key === upload.uri ? null : 'blob:test');
  jest.mocked(loadPreviewRaster).mockResolvedValue({ width: 48, height: 48, data: new Uint8ClampedArray(48 * 48 * 4) });
  await act(async () => { root.render(<WheelsTab {...props} selected={selected} />); });
  await act(async () => {
    fields('Pressable').find(n => n.props.accessibilityLabel === 'Preview saved build Winter Uploaded wheel')!.props.onPress();
  });
  expect(button('📤 Share').disabled).toBe(!available);
  expect(!!fields('WheelPreview')[0].props.options.face).toBe(available);
  expect(fields('WheelPreview')[0].props.proposedSize).toBe(available ? build.tireSize : null);
});

it('offers reattachment instead of waiting forever for a missing local photo', async () => {
  jest.mocked(resolvePhotoUri).mockResolvedValue(null);
  await act(async () => { root.render(<WheelsTab {...props} />); });
  expect(button('Reattach photo').disabled).toBe(false);
  await act(async () => { button('Reattach photo').onPress(); });
  expect(fields('CalibrateScreen')[0].props.existing).toBeUndefined();
});
