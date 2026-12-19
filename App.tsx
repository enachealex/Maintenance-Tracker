import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, BackHandler, Platform, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { AppData, MileageCadence, Vehicle, VehicleRecord } from './src/core/types';
import { newVehicleRecord, readGarage } from './src/core/storage';
import { useGarage } from './src/core/useGarage';
import { Button } from './src/components/ui';
import {
  addCustomItem,
  completeTask,
  editLastDoneMileage,
  removeCustomItem,
  scheduleFor,
  setLastDone,
} from './src/features/maintenance/logic';
import { addNotificationResponseListener, syncAllReminders } from './src/notifications';
import { BACKUP_IMPORT_SUPPORTED, exportBackup, pickBackupFile } from './src/core/backup';
import {
  addWebNotificationTapListener,
  getInitialWebNav,
  registerServiceWorker,
  requestPersistentStorage,
  sendTestReminder,
  syncWebReminders,
} from './src/webNotifications';
import { setupWebViewport } from './src/webViewport';
import { colors } from './src/theme';
import { Nav, parentOf, TabKey, tabOf } from './src/shell/nav';
import TabBar from './src/shell/TabBar';
import HomeHub from './src/shell/HomeHub';
import FeatureBoundary from './src/shell/FeatureBoundary';
import MaintenanceTab from './src/features/maintenance/MaintenanceTab';
import WheelsTab from './src/features/wheels/WheelsTab';
import { addBuild, removeBuild, setFittedSize, setPhoto, setPlacardSize } from './src/features/wheels/logic';
import VehicleSetup from './src/features/maintenance/VehicleSetup';
import MileageSetup, { MileageSetupResult } from './src/features/maintenance/MileageSetup';
import Dashboard from './src/features/maintenance/Dashboard';

/**
 * Web/PWA: keep exactly one history entry above the base while off the home
 * screen, so the phone's back button/gesture pops it (handled in App's
 * popstate listener) and navigates in-app instead of closing the app.
 */
function ensureHistoryEntry(): void {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  if (!window.history.state?.mtBack) window.history.pushState({ mtBack: true }, '');
}

export default function App() {
  const { data, dataRef, saved, commit, loadError, unsaved, retry } = useGarage();
  const [reminderAttempt, retryReminders] = useState(0);
  const [reminderError, setReminderError] = useState(false);
  const [, refresh] = useState(0);
  const pending = useRef<{ vehicleId: string; editMileage: boolean } | null>(null);
  const [nav, setNav] = useState<Nav>({ screen: 'home' });
  const navRef = useRef<Nav>(nav);
  navRef.current = nav;

  /** Navigate forward (also arms the back button/gesture on web). */
  const go = useCallback((next: Nav) => {
    if (next.screen !== 'home') ensureHistoryEntry();
    setNav(next);
  }, []);

  /** Navigate back one screen, keeping the browser history in sync on web. */
  const goBack = useCallback(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.history.state?.mtBack) {
      window.history.back(); // the popstate listener moves nav to the parent
      return;
    }
    if (navRef.current.screen !== 'home') setNav(parentOf(navRef.current));
  }, []);

  // Web: the phone's back button/gesture (or browser Back) pops our history
  // entry — go back one screen, re-arming the entry while still off home.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onPop = () => {
      const cur = navRef.current;
      if (cur.screen === 'home') return;
      const parent = parentOf(cur);
      setNav(parent);
      if (parent.screen !== 'home') window.history.pushState({ mtBack: true }, '');
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Native Android: hardware back goes back one screen; from home it exits.
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (navRef.current.screen === 'home') return false; // default: leave app
      setNav(parentOf(navRef.current));
      return true;
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    setupWebViewport(); // web: fill the usable screen (dvh + safe-area support)
    registerServiceWorker(); // web/PWA: enables offline background reminders + push
    requestPersistentStorage(); // web: shield local data from storage eviction
    pending.current = getInitialWebNav();
    const open = (tap: { vehicleId: string; editMileage: boolean }) => {
      if (!dataRef.current) pending.current = tap;
      else if (dataRef.current.vehicles.some((v) => v.id === tap.vehicleId)) {
        go({ screen: 'vehicle', id: tap.vehicleId, editMileage: tap.editMileage, from: 'maintenance' });
      }
    };
    const native = addNotificationResponseListener(({ vehicleId, kind }) =>
      open({ vehicleId, editMileage: kind === 'mileage' }));
    const web = addWebNotificationTapListener(open);
    return () => { native(); web(); };
  }, [dataRef, go]);

  useEffect(() => {
    if (!data || !pending.current) return;
    const tap = pending.current;
    pending.current = null;
    if (data.vehicles.some((v) => v.id === tap.vehicleId)) {
      go({ screen: 'vehicle', id: tap.vehicleId, editMileage: tap.editMileage, from: 'maintenance' });
    }
  }, [data, go]);

  useEffect(() => {
    if (!saved) return;
    let active = true;
    const sync = () => {
      Promise.all([syncAllReminders(saved), syncWebReminders(saved)])
        .then(() => { if (active) setReminderError(false); })
        .catch(() => { if (active) setReminderError(true); });
    };
    sync();
    const tick = () => refresh((n) => n + 1);
    const resume = () => { tick(); sync(); };
    const timer = setInterval(tick, 60_000);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') resume();
    });
    return () => { active = false; clearInterval(timer); sub.remove(); };
  }, [saved, reminderAttempt]);

  const handleNotificationsEnabled = useCallback(() => {
    if (saved) syncWebReminders(saved, { confirm: true }).then(
      () => setReminderError(false), () => setReminderError(true),
    );
  }, [saved]);

  const handleSendTestReminder = useCallback(async () => {
    return dataRef.current ? sendTestReminder(dataRef.current) : false;
  }, []);

  const handleExportBackup = useCallback(() => {
    if (dataRef.current) exportBackup(dataRef.current);
  }, []);

  const handleImportBackup = useCallback(async () => {
    const raw = await pickBackupFile();
    if (raw == null) return;
    const notify = (msg: string) =>
      Platform.OS === 'web' ? window.alert(msg) : Alert.alert('Import backup', msg);
    let imported: AppData;
    try {
      imported = readGarage(raw);
    } catch (error) {
      notify(`${error instanceof Error ? error.message : 'Invalid backup.'} Your garage was left unchanged.`);
      return;
    }
    const current = dataRef.current;
    const n = imported.vehicles.length;
    const replaceNote =
      current && current.vehicles.length > 0
        ? ` This replaces the ${current.vehicles.length} vehicle${
            current.vehicles.length > 1 ? 's' : ''
          } currently in your garage.`
        : loadError ? ' This replaces the unreadable garage on this device.' : '';
    const message = `Restore ${n} vehicle${n === 1 ? '' : 's'} from this backup?${replaceNote}`;
    const apply = () => {
      commit(imported);
      setNav({ screen: 'home' });
    };
    if (Platform.OS === 'web') {
      if (window.confirm(message)) apply();
    } else {
      Alert.alert('Import backup', message, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Restore', style: 'destructive', onPress: apply },
      ]);
    }
  }, [commit, loadError]);

  const updateVehicle = useCallback(
    (id: string, fn: (rec: VehicleRecord) => VehicleRecord) => {
      const cur = dataRef.current;
      if (!cur) return;
      commit({ ...cur, vehicles: cur.vehicles.map((v) => (v.id === id ? fn(v) : v)) });
    },
    [commit],
  );

  if (!data) {
    return (
      <View style={[styles.container, { justifyContent: 'center' }]}>
        {loadError ? (
          <View style={{ padding: 24, gap: 16 }}>
            <Text style={{ color: colors.text, fontSize: 22 }}>Couldn't open your garage</Text>
            <Text style={{ color: colors.textDim }}>
              Your saved data is untouched. Retry or restore a known good backup.
            </Text>
            <Button title="Retry" onPress={retry} />
            {BACKUP_IMPORT_SUPPORTED && (
              <Button title="Restore a backup" variant="ghost" onPress={handleImportBackup} />
            )}
          </View>
        ) : <ActivityIndicator color={colors.accent} size="large" />}
      </View>
    );
  }

  const handleMileageSetup = (
    vehicle: Vehicle,
    { mileage, oilType, answers }: MileageSetupResult,
    from: TabKey,
  ) => {
    let rec = newVehicleRecord({
      vehicle,
      currentMileage: mileage,
      mileageUpdatedAt: new Date().toISOString(),
      oilType,
    });
    // Translate questionnaire answers into "last done" mileages. A user
    // guesstimate of "miles ago" wins; otherwise fall back per choice:
    //   recently   → done at roughly current mileage (not due for a full interval)
    //   a while ago→ done ~3/4 of an interval ago (due again fairly soon)
    //   unknown    → no record (shows as due now)
    // The oil-adjusted schedule keeps the oil-change math on the chosen interval.
    for (const item of scheduleFor(oilType)) {
      const answer = answers[item.id];
      if (!answer) continue;
      if (answer.choice === 'unknown') rec = setLastDone(rec, item.id, null);
      else if (answer.milesAgo != null)
        rec = setLastDone(rec, item.id, Math.max(0, mileage - answer.milesAgo));
      else if (answer.choice === 'recent') rec = setLastDone(rec, item.id, mileage);
      else rec = setLastDone(rec, item.id, Math.max(0, mileage - Math.round(item.intervalMiles * 0.75)));
    }
    commit({ ...data, vehicles: [...data.vehicles, rec] });
    go({ screen: 'vehicle', id: rec.id, from });
  };

  const removeVehicle = (id: string) => {
    commit({ ...data, vehicles: data.vehicles.filter((v) => v.id !== id) });
    goBack();
  };

  const homeHub = (
    <HomeHub
      vehicles={data.vehicles}
      onOpenMaintenance={(id) => go({ screen: 'vehicle', id, from: 'maintenance' })}
      onOpenWheels={(id) => go({ screen: 'wheels', vehicleId: id })}
      onAddVehicle={() => go({ screen: 'add-vehicle', from: 'home' })}
      onNotificationsEnabled={handleNotificationsEnabled}
      onSendTestReminder={handleSendTestReminder}
      onExportBackup={handleExportBackup}
      onImportBackup={BACKUP_IMPORT_SUPPORTED ? handleImportBackup : undefined}
    />
  );

  const goToTab = (tab: TabKey) => {
    if (tab === 'home') go({ screen: 'home' });
    else if (tab === 'maintenance') go({ screen: 'maintenance' });
    else go({ screen: 'wheels' });
  };

  let screen: React.ReactNode;
  switch (nav.screen) {
    case 'maintenance':
      screen = (
        <MaintenanceTab
          vehicles={data.vehicles}
          onOpenVehicle={(id) => go({ screen: 'vehicle', id, from: 'maintenance' })}
          onAddVehicle={() => go({ screen: 'add-vehicle', from: 'maintenance' })}
        />
      );
      break;
    case 'wheels':
      screen = (
        <FeatureBoundary name="Tires">
        <WheelsTab
          key={nav.vehicleId ?? 'picker'}
          vehicles={data.vehicles}
          selectedId={nav.vehicleId}
          onSelectVehicle={(id) => go({ screen: 'wheels', vehicleId: id })}
          onBack={goBack}
          onAddVehicle={() => go({ screen: 'add-vehicle', from: 'wheels' })}
          onSetPhoto={(id, photo) => updateVehicle(id, (r) => setPhoto(r, photo))}
          onSetPlacardSize={(id, size) => updateVehicle(id, (r) => setPlacardSize(r, size))}
          onSetFittedSize={(id, size) => updateVehicle(id, (r) => setFittedSize(r, size))}
          onAddBuild={(id, size) => updateVehicle(id, (r) => addBuild(r, size))}
          onRemoveBuild={(id, buildId) => updateVehicle(id, (r) => removeBuild(r, buildId))}
          onTrackBuild={(id, size) =>
            updateVehicle(id, (r) =>
              addCustomItem(r, { name: `Tires ${size} — rotation`, intervalMiles: 5000, milesAgo: 0 }),
            )
          }
        />
        </FeatureBoundary>
      );
      break;
    case 'add-vehicle':
      screen = (
        <VehicleSetup
          onDone={(vehicle) => go({ screen: 'add-mileage', vehicle, from: nav.from })}
          onCancel={data.vehicles.length > 0 ? goBack : undefined}
        />
      );
      break;
    case 'add-mileage':
      screen = (
        <MileageSetup
          vehicle={nav.vehicle}
          onDone={(result) => handleMileageSetup(nav.vehicle, result, nav.from)}
        />
      );
      break;
    case 'vehicle': {
      const rec = data.vehicles.find((v) => v.id === nav.id);
      if (!rec) {
        screen = homeHub;
        break;
      }
      screen = (
        <Dashboard
          key={rec.id}
          rec={rec}
          startEditingMileage={nav.editMileage}
          onCompleteTask={(itemId) =>
            updateVehicle(rec.id, (r) => completeTask(r, itemId, r.currentMileage))
          }
          onEditLastDone={(itemId, mileage) =>
            updateVehicle(rec.id, (r) => editLastDoneMileage(r, itemId, mileage))
          }
          onSetOilType={(oilType) => updateVehicle(rec.id, (r) => ({ ...r, oilType }))}
          onUpdateMileage={(mileage) =>
            updateVehicle(rec.id, (r) => ({
              ...r,
              currentMileage: mileage,
              mileageUpdatedAt: new Date().toISOString(),
            }))
          }
          onSetCadence={(cadence: MileageCadence, customDays: number) =>
            updateVehicle(rec.id, (r) => ({ ...r, mileageCadence: cadence, mileageCustomDays: customDays }))
          }
          onSetMaintenanceCadence={(cadence: MileageCadence, customDays: number) =>
            updateVehicle(rec.id, (r) => ({
              ...r,
              maintenanceCadence: cadence,
              maintenanceCustomDays: customDays,
            }))
          }
          onAddCustomItem={(fields) => updateVehicle(rec.id, (r) => addCustomItem(r, fields))}
          onRemoveCustomItem={(itemId) => updateVehicle(rec.id, (r) => removeCustomItem(r, itemId))}
          onBack={goBack}
          onRemove={() => removeVehicle(rec.id)}
        />
      );
      break;
    }
    default:
      screen = homeHub;
  }

  return (
    <View style={styles.container}>
      {/* The tab bar sits below the screen in normal flow, so scrolling
          content is never hidden behind it. It stays visible on every screen,
          including pushed ones — tapping a tab from anywhere lands on that
          tab's root. */}
      <View style={styles.body}>{screen}</View>
      {(unsaved || reminderError) && (
        <View style={{ padding: 12, gap: 8, backgroundColor: colors.warnSoft }}>
          <Text accessibilityRole="alert" style={{ color: colors.warn }}>
            {unsaved ? 'Changes are unsaved. Keep the app open and retry.'
              : 'Could not sync all reminders. Check your connection or notification settings.'}
          </Text>
          <Button title="Retry" size="compact" onPress={unsaved ? retry : () => retryReminders((n) => n + 1)} />
        </View>
      )}
      <TabBar active={tabOf(nav)} onSelect={goToTab} />
      <StatusBar style="light" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  body: { flex: 1 },
});
