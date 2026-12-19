import { Nav, openVehicle, parentOf, TABS } from '../nav';

const vehicle = { year: 2019, make: 'Ford', model: 'Mustang', trim: 'GT', engine: '5.0L V8' };

it('offers Maintenance first and Tires second', () => {
  expect(TABS.map((t) => t.label)).toEqual(['Maintenance', 'Tires']);
  expect(openVehicle('a')).toEqual({ screen: 'vehicle', id: 'a', tab: 'maintenance', editMileage: false });
});

it('opens mileage reminders in the selected vehicle’s maintenance tab', () => {
  expect(openVehicle('b', true)).toMatchObject({ id: 'b', tab: 'maintenance', editMileage: true });
});

it.each(TABS)('returns directly to the garage from $label', ({ key }) => {
  expect(parentOf({ screen: 'vehicle', id: 'a', tab: key })).toEqual({ screen: 'home' });
});

it('steps back through vehicle setup and ends at the garage', () => {
  const mileage: Nav = { screen: 'add-mileage', vehicle };
  const setup = parentOf(mileage);
  expect(setup).toEqual({ screen: 'add-vehicle' });
  expect(parentOf(setup)).toEqual({ screen: 'home' });
  expect(parentOf({ screen: 'home' })).toEqual({ screen: 'home' });
});
