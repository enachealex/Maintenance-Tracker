import React from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Button, Screen } from '../components/ui';
import NotificationPrompt from '../components/NotificationPrompt';
import { colors, spacing } from '../theme';
import { dueCount } from '../features/maintenance/logic';
import { VehicleRecord } from '../core/types';
import VehicleList from './VehicleList';

export default function HomeHub({
  vehicles,
  onOpenVehicle,
  onAddVehicle,
  onNotificationsEnabled,
  onSendTestReminder,
  onExportBackup,
  onImportBackup,
}: {
  vehicles: VehicleRecord[];
  onOpenVehicle: (id: string) => void;
  onAddVehicle: () => void;
  onNotificationsEnabled: () => void;
  onSendTestReminder: () => Promise<boolean>;
  onExportBackup: () => void;
  onImportBackup?: () => void;
}) {
  const totalDue = vehicles.reduce((sum, v) => sum + dueCount(v), 0);
  const wide = useWindowDimensions().width >= 768;
  return (
    <Screen>
      <View style={styles.titleRow}>
        <Text style={styles.h1}>🚗 My Garage</Text>
        <Button title="＋ Add" size="compact" onPress={onAddVehicle} />
      </View>
      <Text style={[styles.sub, wide && styles.centered]}>
        {vehicles.length === 0
          ? 'Add your first vehicle to track maintenance and try new tires.'
          : `${vehicles.length} vehicle${vehicles.length > 1 ? 's' : ''} · ${
              totalDue === 0
                ? 'all caught up'
                : `${totalDue} item${totalDue > 1 ? 's' : ''} needing attention`
            }`}
      </Text>

      {vehicles.length > 0 && (
        <NotificationPrompt onEnabled={onNotificationsEnabled} onSendTest={onSendTestReminder} />
      )}

      <VehicleList
        vehicles={vehicles}
        emptyText="Your garage is empty."
        onOpenVehicle={onOpenVehicle}
      />

      {(vehicles.length > 0 || onImportBackup) && (
        <View style={styles.backupBlock}>
          <View style={[styles.backupRow, wide && styles.centerRow]}>
            {vehicles.length > 0 && (
              <Button title="Export backup" variant="ghost" size="compact" onPress={onExportBackup} />
            )}
            {onImportBackup && (
              <Button title="Import backup" variant="ghost" size="compact" onPress={onImportBackup} />
            )}
          </View>
          <Text style={styles.backupHint}>
            Backups include your garage, service history and tire builds. Photos stay on
            this device. Reattach them in Tires after moving to another device.
          </Text>
        </View>
      )}
      <View style={{ height: spacing.xl }} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  titleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.xs,
  },
  h1: { color: colors.text, fontSize: 28, fontWeight: '800' },
  sub: { color: colors.textDim, fontSize: 15, marginBottom: spacing.lg },
  centered: { textAlign: 'center' },
  centerRow: { alignItems: 'center' },
  backupBlock: { marginTop: spacing.lg },
  backupRow: { flexDirection: 'row', justifyContent: 'center', gap: spacing.sm },
  backupHint: {
    color: colors.textDim,
    fontSize: 12,
    textAlign: 'center',
    marginTop: spacing.sm,
  },
});
