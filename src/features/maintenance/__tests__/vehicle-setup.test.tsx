import React, { act } from 'react';
import { createRoot } from 'test-renderer';
import VehicleSetup from '../VehicleSetup';
import { getMakes, getModels, getTrims, MakeInfo, TrimInfo } from '../../../core/vehicles';

jest.mock('../../../components/ui', () => ({
  Screen: 'Screen', Button: 'Button', Card: 'Card', SelectField: 'SelectField', Field: 'Field',
}));
jest.mock('../../../core/vehicles', () => ({
  getMakes: jest.fn(), getModels: jest.fn(), getTrims: jest.fn(), getYears: () => [2019, 2020],
}));

function delayed<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

it('ignores stale make, model and trim responses when switching vehicles', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const root = createRoot();
  const makes = delayed<MakeInfo[]>(), models = delayed<string[]>(), trims = delayed<TrimInfo[]>();
  jest.mocked(getMakes).mockReturnValueOnce(makes.promise).mockResolvedValueOnce([
    { name: 'Honda', id: 1 }, { name: 'Ford', id: 2 },
  ]);
  jest.mocked(getModels).mockReturnValueOnce(models.promise).mockResolvedValueOnce(['Focus', 'Fusion']);
  jest.mocked(getTrims).mockReturnValueOnce(trims.promise).mockResolvedValueOnce([{ trim: 'SE', engine: '2.5L' }]);
  await act(async () => { root.render(<VehicleSetup onDone={jest.fn()} />); });
  const field = (name: string) => root.container.queryAll((v) => v.props.label === name)[0].props;
  const choose = (name: string, option: string) => act(async () => { field(name).onSelect(option); });
  await choose('Year', '2019');
  await choose('Year', '2020');
  await act(async () => { makes.resolve([{ name: 'Old', id: 3 }]); });
  expect(field('Make').options).toEqual(['Honda', 'Ford']);
  await choose('Make', 'Honda');
  await choose('Make', 'Ford');
  await act(async () => { models.resolve(['Civic']); });
  expect(field('Model').options).toEqual(['Focus', 'Fusion']);
  await choose('Model', 'Focus');
  await choose('Model', 'Fusion');
  await act(async () => { trims.resolve([{ trim: 'ST', engine: '2.0L' }]); });
  expect(field('Sub-model & engine').options).toEqual(['SE — 2.5L']);
  await act(async () => { root.unmount(); });
});
