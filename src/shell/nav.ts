import type { Vehicle } from '../core/types';

export type TabKey = 'maintenance' | 'wheels';
export const TABS: { key: TabKey; label: string; icon: string }[] = [
  { key: 'maintenance', label: 'Maintenance', icon: '🔧' },
  { key: 'wheels', label: 'Tires', icon: '🛞' },
];

export type Nav =
  | { screen: 'home' }
  | { screen: 'add-vehicle' }
  | { screen: 'add-mileage'; vehicle: Vehicle }
  | { screen: 'vehicle'; id: string; tab: TabKey; editMileage?: boolean };

export function openVehicle(id: string, editMileage = false): Nav {
  return { screen: 'vehicle', id, tab: 'maintenance', editMileage };
}

// The tabs are peers within one vehicle. Back always leaves that vehicle.
export function parentOf(n: Nav): Nav {
  if (n.screen === 'add-mileage') return { screen: 'add-vehicle' };
  return { screen: 'home' };
}
