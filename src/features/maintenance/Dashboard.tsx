import React, { useEffect, useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  OIL_TYPES,
  computeTasks,
  dueDescription,
  fmtMiles,
  isCustomItem,
  oilTypeOf,
  vehicleName,
} from './logic';
import { CADENCE_OPTIONS, daysSinceMileageUpdate, isMileageStale } from './cadence';
import { Button, Card, CollapsibleCard, Field, Screen, SelectField } from '../../components/ui';
import { colors, spacing } from '../../theme';
import { ComputedTask, MileageCadence, OilType, VehicleRecord } from '../../core/types';

const OIL_TYPE_KEYS: OilType[] = ['synthetic-blend', 'full-synthetic'];
const oilTypeLabel = (t: OilType) =>
  `${OIL_TYPES[t].label} — every ${OIL_TYPES[t].intervalMiles.toLocaleString()} mi`;

type OilControl = { value: OilType; onChange: (t: OilType) => void };

export default function Dashboard({
  rec,
  startEditingMileage,
  onCompleteTask,
  onUpdateMileage,
  onEditLastDone,
  onSetOilType,
  onSetCadence,
  onSetMaintenanceCadence,
  onAddCustomItem,
  onRemoveCustomItem,
  onBack,
  onRemove,
}: {
  rec: VehicleRecord;
  startEditingMileage?: boolean;
  onCompleteTask: (itemId: string) => void;
  onUpdateMileage: (mileage: number) => void;
  onEditLastDone: (itemId: string, mileage: number | null) => void;
  onSetOilType: (oilType: OilType) => void;
  onSetCadence: (cadence: MileageCadence, customDays: number) => void;
  onSetMaintenanceCadence: (cadence: MileageCadence, customDays: number) => void;
  onAddCustomItem: (fields: { name: string; intervalMiles: number; milesAgo: number | null }) => void;
  onRemoveCustomItem: (itemId: string) => void;
  onBack: () => void;
  onRemove: () => void;
}) {
  const tasks = computeTasks(rec);
  const overdue = tasks.filter((t) => t.status === 'overdue');
  const dueSoon = tasks.filter((t) => t.status === 'due-soon');
  const upcoming = tasks.filter((t) => t.status === 'ok');

  const [editingMileage, setEditingMileage] = useState(!!startEditingMileage);
  const [mileageText, setMileageText] = useState('');
  const [customDaysText, setCustomDaysText] = useState(String(rec.mileageCustomDays));
  const [maintDaysText, setMaintDaysText] = useState(String(rec.maintenanceCustomDays ?? 7));
  const [addingCustom, setAddingCustom] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customInterval, setCustomInterval] = useState('');
  const [customLastAgo, setCustomLastAgo] = useState('');

  useEffect(() => {
    if (startEditingMileage) {
      setMileageText('');
      setEditingMileage(true);
    }
  }, [startEditingMileage]);

  const v = rec.vehicle;
  const stale = isMileageStale(rec);

  const confirm = (title: string, message: string, onYes: () => void, destructive = false) => {
    if (Platform.OS === 'web') {
      if (window.confirm(`${title}\n\n${message}`)) onYes();
    } else {
      Alert.alert(title, message, [
        { text: 'Cancel', style: 'cancel' },
        { text: destructive ? 'Remove' : 'Done ✓', style: destructive ? 'destructive' : 'default', onPress: onYes },
      ]);
    }
  };

  const confirmComplete = (task: ComputedTask) =>
    confirm(
      'Mark complete',
      `Mark "${task.item.name}" as done at ${fmtMiles(rec.currentMileage)}? Its reminder will stop.`,
      () => onCompleteTask(task.item.id),
    );

  const saveMileage = () => {
    const m = parseInt(mileageText.replace(/[^0-9]/g, ''), 10);
    if (Number.isSafeInteger(m) && m > 0) {
      onUpdateMileage(m);
      setEditingMileage(false);
    }
  };

  // A service can't have been done at a higher reading than the odometer shows.
  const editLastDone = (itemId: string, mileage: number | null) =>
    onEditLastDone(itemId, mileage == null ? null : Math.min(mileage, rec.currentMileage));

  const keyForLabel = (label: string): MileageCadence =>
    CADENCE_OPTIONS.find((o) => o.label === label)!.key;

  const displayCadence = (cadence: MileageCadence, days: number) =>
    cadence === 'custom'
      ? `Custom (every ${Math.max(1, days)} day${days === 1 ? '' : 's'})`
      : CADENCE_OPTIONS.find((o) => o.key === cadence)!.label;

  const chooseCadence = (cadence: MileageCadence) => {
    const days = rec.mileageCustomDays;
    onSetCadence(cadence, days);
  };

  const chooseMaintCadence = (cadence: MileageCadence) => {
    const days = rec.maintenanceCustomDays;
    onSetMaintenanceCadence(cadence, days);
  };

  const saveCustomItem = () => {
    const name = customName.trim();
    const intervalMiles = parseInt(customInterval.replace(/[^0-9]/g, ''), 10);
    if (!name || !Number.isSafeInteger(intervalMiles) || intervalMiles <= 0) return;
    const agoDigits = customLastAgo.replace(/[^0-9]/g, '');
    const milesAgo = agoDigits === '' ? null : Math.min(parseInt(agoDigits, 10), rec.currentMileage);
    onAddCustomItem({ name, intervalMiles, milesAgo });
    setAddingCustom(false);
  };

  const confirmRemoveCustom = (task: ComputedTask) =>
    confirm(
      'Remove custom item',
      `Remove "${task.item.name}" and its history from this vehicle?`,
      () => onRemoveCustomItem(task.item.id),
      true,
    );

  // Oil type lives on the oil-change item itself: it's the one setting that
  // belongs to a single task, not the vehicle-wide chrome above.
  const oilControlFor = (task: ComputedTask): OilControl | undefined =>
    task.item.id === 'oil-change' ? { value: oilTypeOf(rec), onChange: onSetOilType } : undefined;

  return (
    <Screen topPadding={56}>
      <Pressable
        onPress={onBack}
        accessibilityRole="button"
        accessibilityLabel="Back to garage"
        hitSlop={8}
        style={({ pressed }) => [styles.backButton, pressed && { opacity: 0.7 }]}
      >
        <Text style={styles.backArrow}>‹</Text>
        <Text style={styles.backText}>Garage</Text>
      </Pressable>

      <Text style={styles.h1}>{vehicleName(rec)}</Text>
      <Text style={styles.sub}>
        {v.trim} · {v.engine}
      </Text>

      <Card style={styles.mileageCard}>
        {editingMileage ? (
          <>
            <Field
              label="New odometer reading"
              value={mileageText}
              onChangeText={setMileageText}
              placeholder={String(rec.currentMileage)}
              keyboardType="numeric"
            />
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              <View style={{ flex: 1 }}>
                <Button title="Cancel" variant="ghost" onPress={() => setEditingMileage(false)} />
              </View>
              <View style={{ flex: 1 }}>
                <Button title="Save" onPress={saveMileage} />
              </View>
            </View>
          </>
        ) : (
          <View style={styles.mileageRow}>
            <View>
              <Text style={styles.mileageValue}>{rec.currentMileage.toLocaleString()} mi</Text>
              <Text style={styles.sub}>
                current mileage
                {rec.mileageUpdatedAt
                  ? ` · updated ${daysSinceMileageUpdate(rec)}d ago`
                  : ''}
              </Text>
            </View>
            <Button
              title="Update"
              variant={stale ? 'primary' : 'ghost'}
              onPress={() => {
                setMileageText('');
                setEditingMileage(true);
              }}
            />
          </View>
        )}
      </Card>

      {stale && !editingMileage && (
        <Text style={styles.staleBanner}>
          🧭 It's been {daysSinceMileageUpdate(rec)} days since your last mileage update — refresh it
          so your reminders stay accurate.
        </Text>
      )}

      <CollapsibleCard
        title="🔔 Reminder frequency"
        summary={`Mileage: ${displayCadence(rec.mileageCadence, rec.mileageCustomDays)} · Maintenance: ${displayCadence(rec.maintenanceCadence ?? 'weekly', rec.maintenanceCustomDays ?? 7)}`}
      >
        <SelectField
          label="Remind me to update mileage"
          value={displayCadence(rec.mileageCadence, rec.mileageCustomDays)}
          placeholder="Choose frequency"
          options={CADENCE_OPTIONS.map((o) => o.label)}
          onSelect={(label) => chooseCadence(keyForLabel(label))}
        />
        {rec.mileageCadence === 'custom' && (
          <Field
            label="Mileage reminder: every how many days?"
            value={customDaysText}
            onChangeText={(t) => {
              if (t.replace(/[^0-9]/g, '').length > 5) return;
              setCustomDaysText(t);
              const d = parseInt(t.replace(/[^0-9]/g, ''), 10);
              if (d > 0) onSetCadence('custom', d);
            }}
            placeholder="e.g. 10"
            keyboardType="numeric"
          />
        )}
        <SelectField
          label="Remind me about due maintenance"
          value={displayCadence(rec.maintenanceCadence ?? 'weekly', rec.maintenanceCustomDays ?? 7)}
          placeholder="Choose frequency"
          options={CADENCE_OPTIONS.map((o) => o.label)}
          onSelect={(label) => chooseMaintCadence(keyForLabel(label))}
        />
        {rec.maintenanceCadence === 'custom' && (
          <Field
            label="Maintenance reminder: every how many days?"
            value={maintDaysText}
            onChangeText={(t) => {
              if (t.replace(/[^0-9]/g, '').length > 5) return;
              setMaintDaysText(t);
              const d = parseInt(t.replace(/[^0-9]/g, ''), 10);
              if (d > 0) onSetMaintenanceCadence('custom', d);
            }}
            placeholder="e.g. 3"
            keyboardType="numeric"
          />
        )}
        <Text style={styles.cadenceHint}>
          You'll be reminded at most this often — mileage prompts when the reading goes stale,
          maintenance reminders while items are due. Tap a reminder to jump straight here.
        </Text>
      </CollapsibleCard>

      {overdue.length + dueSoon.length === 0 && (
        <Text style={styles.notice}>✅ All caught up — nothing due right now.</Text>
      )}

      <Section title={`Overdue (${overdue.length})`} empty="Nothing overdue. 🎉">
        {overdue.map((t) => (
          <TaskRow
            key={t.item.id}
            task={t}
            onComplete={() => confirmComplete(t)}
            onEditLastDone={(m) => editLastDone(t.item.id, m)}
            oilControl={oilControlFor(t)}
            onRemove={isCustomItem(t.item.id) ? () => confirmRemoveCustom(t) : undefined}
          />
        ))}
      </Section>

      <Section title={`Due soon (${dueSoon.length})`} empty="No services due soon.">
        {dueSoon.map((t) => (
          <TaskRow
            key={t.item.id}
            task={t}
            onComplete={() => confirmComplete(t)}
            onEditLastDone={(m) => editLastDone(t.item.id, m)}
            oilControl={oilControlFor(t)}
            onRemove={isCustomItem(t.item.id) ? () => confirmRemoveCustom(t) : undefined}
          />
        ))}
      </Section>

      <Section title="Upcoming" empty="">
        {upcoming.map((t) => (
          <TaskRow
            key={t.item.id}
            task={t}
            onComplete={() => confirmComplete(t)}
            onEditLastDone={(m) => editLastDone(t.item.id, m)}
            oilControl={oilControlFor(t)}
            onRemove={isCustomItem(t.item.id) ? () => confirmRemoveCustom(t) : undefined}
          />
        ))}
      </Section>

      {addingCustom ? (
        <Card>
          <Text style={styles.cadenceLabel}>🔧 New custom maintenance</Text>
          <Field
            label="Name"
            value={customName}
            onChangeText={setCustomName}
            placeholder="e.g. Timing belt, Fuel filter"
          />
          <Field
            label="Repeat every (miles)"
            value={customInterval}
            onChangeText={setCustomInterval}
            placeholder="e.g. 60000"
            keyboardType="numeric"
          />
          <Field
            label="Last done how many miles ago? (blank = never / not sure)"
            value={customLastAgo}
            onChangeText={setCustomLastAgo}
            placeholder="e.g. 12000"
            keyboardType="numeric"
          />
          <View style={{ flexDirection: 'row', gap: spacing.sm }}>
            <View style={{ flex: 1 }}>
              <Button title="Cancel" variant="ghost" onPress={() => setAddingCustom(false)} />
            </View>
            <View style={{ flex: 1 }}>
              <Button title="Add item" onPress={saveCustomItem} />
            </View>
          </View>
        </Card>
      ) : (
        <Button
          title="＋ Add custom maintenance"
          variant="ghost"
          onPress={() => {
            setCustomName('');
            setCustomInterval('');
            setCustomLastAgo('');
            setAddingCustom(true);
          }}
        />
      )}

      <Text style={styles.disclaimer}>
        Intervals are industry-standard averages — your owner's manual takes precedence.
      </Text>

      <Button
        title="Remove this vehicle"
        variant="danger"
        onPress={() =>
          confirm(
            'Remove vehicle',
            `Remove your ${vehicleName(rec)} and all its history? This can't be undone.`,
            onRemove,
            true,
          )
        }
      />
      <View style={{ height: spacing.xl }} />
    </Screen>
  );
}

function Section({
  title,
  empty,
  children,
}: {
  title: string;
  empty: string;
  children: React.ReactNode;
}) {
  const isEmpty = React.Children.count(children) === 0;
  if (isEmpty && !empty) return null;
  return (
    <View style={{ marginBottom: spacing.md }}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {isEmpty ? <Text style={styles.emptyText}>{empty}</Text> : children}
    </View>
  );
}

const fmtHistoryDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

function TaskRow({
  task,
  onComplete,
  onEditLastDone,
  onRemove,
  oilControl,
}: {
  task: ComputedTask;
  onComplete: () => void;
  onEditLastDone: (mileage: number | null) => void;
  onRemove?: () => void;
  oilControl?: OilControl;
}) {
  const { item, status, state } = task;
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const [choosingOil, setChoosingOil] = useState(false);
  const badge =
    status === 'overdue'
      ? { color: colors.danger, bg: colors.dangerSoft }
      : status === 'due-soon'
        ? { color: colors.warn, bg: colors.warnSoft }
        : { color: colors.ok, bg: colors.okSoft };
  const history = [...state.history].reverse(); // newest first

  const startEdit = () => {
    setEditText(state.lastDoneMileage != null ? String(state.lastDoneMileage) : '');
    setEditing(true);
  };

  const saveEdit = () => {
    const digits = editText.replace(/[^0-9]/g, '');
    onEditLastDone(digits === '' ? null : parseInt(digits, 10));
    setEditing(false);
  };

  return (
    <Card style={{ marginBottom: spacing.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ flex: 1 }}>
          <Text style={styles.taskName}>
            {item.icon} {item.name}
          </Text>
          <Pressable onPress={startEdit} hitSlop={4}>
            <Text style={styles.taskMeta}>
              every {item.intervalMiles.toLocaleString()} mi
              {item.intervalMonths ? ` / ${item.intervalMonths} mo` : ''}
              {state.lastDoneMileage != null
                ? ` · last done at ${fmtMiles(state.lastDoneMileage)}`
                : ' · no record yet'}
              <Text style={styles.editLink}> ✎ edit</Text>
            </Text>
          </Pressable>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            <View style={[styles.badge, { backgroundColor: badge.bg }]}>
              <Text style={{ color: badge.color, fontSize: 12, fontWeight: '700' }}>
                {dueDescription(task)}
              </Text>
            </View>
            {history.length > 0 && (
              <Pressable onPress={() => setShowHistory((s) => !s)} hitSlop={6}>
                <Text style={styles.historyLink}>
                  🕓 {history.length} {showHistory ? '▴' : '▾'}
                </Text>
              </Pressable>
            )}
          </View>
        </View>
        {onRemove && (
          <Pressable style={styles.removeButton} onPress={onRemove} hitSlop={8}>
            <Text style={{ color: colors.textDim, fontSize: 16 }}>✕</Text>
          </Pressable>
        )}
        {status !== 'ok' && (
          <Pressable style={styles.checkButton} onPress={onComplete} hitSlop={8}>
            <Text style={{ color: colors.ok, fontSize: 22 }}>✓</Text>
          </Pressable>
        )}
      </View>
      {oilControl && (
        <View style={styles.oilBox}>
          <View style={styles.oilRow}>
            <Text style={styles.oilCurrent}>🛢️ {OIL_TYPES[oilControl.value].label}</Text>
            <Pressable onPress={() => setChoosingOil((c) => !c)} hitSlop={6}>
              <Text style={styles.oilChange}>{choosingOil ? 'Close' : 'Change'}</Text>
            </Pressable>
          </View>
          {choosingOil && (
            <>
              {OIL_TYPE_KEYS.map((k) => (
                <Pressable
                  key={k}
                  onPress={() => {
                    oilControl.onChange(k);
                    setChoosingOil(false);
                  }}
                  style={({ pressed }) => [
                    styles.oilOption,
                    k === oilControl.value && styles.oilOptionActive,
                    pressed && { opacity: 0.7 },
                  ]}
                >
                  <Text style={styles.oilOptionText}>
                    {k === oilControl.value ? '✓ ' : ''}
                    {oilTypeLabel(k)}
                  </Text>
                </Pressable>
              ))}
              <Text style={styles.oilHint}>
                Sets how often this reminder comes due. Check your last oil-change sticker or
                receipt if you're not sure which oil was used.
              </Text>
            </>
          )}
        </View>
      )}
      {showHistory && history.length > 0 && (
        <View style={styles.historyBox}>
          {history.map((h, i) => (
            <Text key={`${h.date}-${i}`} style={styles.historyRow}>
              ✓ {fmtMiles(h.mileage)} · {fmtHistoryDate(h.date)}
            </Text>
          ))}
        </View>
      )}
      {editing && (
        <View style={styles.editBox}>
          <Field
            label="Odometer when this was last done (blank = never / no record)"
            value={editText}
            onChangeText={setEditText}
            placeholder="e.g. 52000"
            keyboardType="numeric"
          />
          <View style={{ flexDirection: 'row', gap: spacing.sm }}>
            <View style={{ flex: 1 }}>
              <Button title="Cancel" variant="ghost" onPress={() => setEditing(false)} />
            </View>
            <View style={{ flex: 1 }}>
              <Button title="Save" onPress={saveEdit} />
            </View>
          </View>
        </View>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  backButton: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.accentSoft,
    borderWidth: 1,
    borderColor: colors.accent,
    borderRadius: 999,
    paddingVertical: 8,
    paddingHorizontal: 16,
    marginBottom: spacing.md,
  },
  backArrow: { color: colors.accent, fontSize: 22, fontWeight: '800', lineHeight: 22 },
  backText: { color: colors.accent, fontSize: 16, fontWeight: '700' },
  h1: { color: colors.text, fontSize: 24, fontWeight: '800' },
  sub: { color: colors.textDim, fontSize: 14, marginTop: 2 },
  mileageCard: { marginTop: spacing.md, marginBottom: spacing.md },
  mileageRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  mileageValue: { color: colors.text, fontSize: 26, fontWeight: '800' },
  staleBanner: {
    color: colors.warn,
    backgroundColor: colors.warnSoft,
    fontSize: 13,
    borderRadius: 12,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  cadenceLabel: { color: colors.text, fontSize: 15, fontWeight: '700', marginBottom: spacing.sm },
  cadenceHint: { color: colors.textDim, fontSize: 12 },
  notice: { color: colors.textDim, fontSize: 13, marginBottom: spacing.md, textAlign: 'center' },
  sectionTitle: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '700',
    marginBottom: spacing.sm,
    marginTop: spacing.sm,
  },
  emptyText: { color: colors.textDim, fontSize: 14 },
  taskName: { color: colors.text, fontSize: 16, fontWeight: '700' },
  taskMeta: { color: colors.textDim, fontSize: 13, marginTop: 2, marginBottom: 6 },
  editLink: { color: colors.accent, fontSize: 12, fontWeight: '600' },
  editBox: {
    marginTop: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.cardBorder,
  },
  historyLink: { color: colors.textDim, fontSize: 12, fontWeight: '600' },
  oilBox: {
    marginTop: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.cardBorder,
  },
  oilRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  oilCurrent: { color: colors.textDim, fontSize: 13 },
  oilChange: { color: colors.accent, fontSize: 13, fontWeight: '700' },
  oilOption: {
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: 10,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    marginTop: spacing.sm,
  },
  oilOptionActive: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
  oilOptionText: { color: colors.text, fontSize: 14, fontWeight: '600' },
  oilHint: { color: colors.textDim, fontSize: 12, marginTop: spacing.sm },
  historyBox: {
    marginTop: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.cardBorder,
    gap: 4,
  },
  historyRow: { color: colors.textDim, fontSize: 13 },
  badge: {
    alignSelf: 'flex-start',
    borderRadius: 999,
    paddingVertical: 3,
    paddingHorizontal: 10,
  },
  checkButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1.5,
    borderColor: colors.ok,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: spacing.sm,
  },
  removeButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: spacing.sm,
  },
  disclaimer: {
    color: colors.textDim,
    fontSize: 12,
    textAlign: 'center',
    marginTop: spacing.md,
    marginBottom: spacing.md,
  },
});
