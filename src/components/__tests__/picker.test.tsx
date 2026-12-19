import React, { act } from 'react';
import { createRoot } from 'test-renderer';
import { SelectField } from '../ui';

const mockScroll = jest.fn();
jest.mock('react-native', () => ({
  Platform: { OS: 'web' }, View: 'View', Modal: 'Modal', Pressable: 'Pressable', TextInput: 'Input', Text: 'Text',
  StyleSheet: { create: (styles: unknown) => styles },
  useWindowDimensions: () => ({ width: 390, height: 800 }),
  FlatList: ({ ref }: { ref: { current: unknown } }) => {
    ref.current = { scrollToIndex: mockScroll };
    return null;
  },
}));

it('handles arrows, Enter and Escape with an empty or populated year search', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const root = createRoot();
  const select = jest.fn();
  await act(async () => {
    root.render(<SelectField label="Year" value={null} placeholder="Year" options={['2022', '2021']} onSelect={select} />);
  });
  const find = (type: string) => root.container.queryAll((node) => node.type === type)[0].props;
  const key = (key: string) => act(async () => { find('Input').onKeyPress({ nativeEvent: { key } }); });
  await act(async () => { find('Pressable').onPress(); });
  await act(async () => { find('Input').onChangeText('9999'); });
  await key('ArrowUp');
  await key('ArrowDown');
  await key('Enter');
  expect(mockScroll).not.toHaveBeenCalled();
  expect(select).not.toHaveBeenCalled();
  await key('Escape');
  expect(find('Modal').visible).toBe(false);
  await act(async () => { find('Pressable').onPress(); });
  await key('ArrowDown');
  await key('ArrowUp');
  await key('Enter');
  expect(select).toHaveBeenCalledWith('2022');
  await act(async () => { root.unmount(); });
});
