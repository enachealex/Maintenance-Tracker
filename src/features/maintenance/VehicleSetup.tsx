import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { getMakes, getModels, getTrims, getYears, MakeInfo, TrimInfo } from '../../core/vehicles';
import { Button, Card, Field, Screen, SelectField } from '../../components/ui';
import { colors, spacing } from '../../theme';
import { Vehicle } from '../../core/types';

export default function VehicleSetup({
  onDone,
  onCancel,
}: {
  onDone: (v: Vehicle) => void;
  onCancel?: () => void;
}) {
  const years = useMemo(() => getYears().map(String), []);
  const [year, setYear] = useState<string | null>(null);
  const [make, setMake] = useState<string | null>(null);
  const [model, setModel] = useState<string | null>(null);
  const [trimChoice, setTrimChoice] = useState<TrimInfo | null>(null);

  const [makes, setMakes] = useState<MakeInfo[]>([]);
  const [models, setModels] = useState<string[]>([]);
  const [trims, setTrims] = useState<TrimInfo[]>([]);
  const [loading, setLoading] = useState<'makes' | 'models' | 'trims' | null>(null);
  const [error, setError] = useState<string | null>(null);

  // When the trim list is empty (very new cars, rare imports), fall back to typing it.
  const [manualTrim, setManualTrim] = useState(false);
  const [trimText, setTrimText] = useState('');
  const [engineText, setEngineText] = useState('');

  const resetTrim = () => {
    setTrimChoice(null);
    setManualTrim(false);
    setTrims([]);
    setTrimText('');
    setEngineText('');
    setError(null);
  };
  const chooseModel = (next: string | null) => {
    if (next === model) return;
    resetTrim();
    setModel(next);
  };
  const chooseMake = (next: string | null) => {
    if (next === make) return;
    chooseModel(null);
    setModels([]);
    setMake(next);
    setError(null);
  };
  const chooseYear = (next: string) => {
    if (next === year) return;
    chooseMake(null);
    setMakes([]);
    setYear(next);
    setError(null);
  };

  // A parent selection invalidates every downstream result, including errors
  // and completion callbacks from slower, previous requests.
  useEffect(() => {
    if (!year) return;
    let current = true;
    setLoading('makes');
    getMakes(Number(year))
      .then((rows) => { if (current) setMakes(rows); })
      .catch(() => { if (current) setError('Could not load vehicle makes. Check your connection.'); })
      .finally(() => { if (current) setLoading(null); });
    return () => { current = false; };
  }, [year]);

  const makeId = makes.find((m) => m.name === make)?.id;
  useEffect(() => {
    if (!year || !makeId) return;
    let current = true;
    setLoading('models');
    getModels(Number(year), makeId)
      .then((rows) => {
        if (!current) return;
        setModels(rows);
        if (!rows.length) setError(`No ${year} models found for ${make}.`);
      })
      .catch(() => { if (current) setError('Could not load models. Check your connection.'); })
      .finally(() => { if (current) setLoading(null); });
    return () => { current = false; };
  }, [year, make, makeId]);

  useEffect(() => {
    if (!year || !make || !model) return;
    let current = true;
    setLoading('trims');
    getTrims(Number(year), make, model)
      .then((rows) => {
        if (!current) return;
        setTrims(rows);
        setManualTrim(rows.length === 0);
      })
      .catch(() => { if (current) setManualTrim(true); })
      .finally(() => { if (current) setLoading(null); });
    return () => { current = false; };
  }, [year, make, model]);

  const trimLabels = useMemo(
    () => trims.map((t) => `${t.trim} — ${t.engine}`),
    [trims],
  );

  const complete =
    year && make && model && (manualTrim ? engineText.trim().length > 0 : !!trimChoice);

  const submit = () => {
    if (!complete) return;
    onDone({
      year: Number(year),
      make: make!,
      model: model!,
      trim: manualTrim ? trimText.trim() || 'Base' : trimChoice!.trim,
      engine: manualTrim ? engineText.trim() : trimChoice!.engine,
    });
  };

  return (
    <Screen topPadding={56}>
      {onCancel && (
        <Pressable onPress={onCancel} hitSlop={8} style={{ marginBottom: spacing.sm }}>
          <Text style={{ color: colors.accent, fontSize: 16, fontWeight: '600' }}>‹ Garage</Text>
        </Pressable>
      )}
      <Text style={styles.h1}>🚗 Your vehicle</Text>
      <Text style={styles.sub}>
        Choose your vehicle. You can adjust the standard checklist after setup.
      </Text>

      <Card>
        <SelectField
          label="Year"
          value={year}
          placeholder="Select year"
          options={years}
          onSelect={chooseYear}
        />
        <SelectField
          label="Make"
          value={make}
          placeholder="Select make"
          options={makes.map((m) => m.name)}
          loading={loading === 'makes'}
          disabled={!year}
          onSelect={chooseMake}
        />
        <SelectField
          label="Model"
          value={model}
          placeholder="Select model"
          options={models}
          loading={loading === 'models'}
          disabled={!make}
          onSelect={chooseModel}
        />

        {!manualTrim && (
          <SelectField
            label="Sub-model & engine"
            value={trimChoice ? `${trimChoice.trim} — ${trimChoice.engine}` : null}
            placeholder="Select trim / engine"
            options={trimLabels}
            loading={loading === 'trims'}
            disabled={!model}
            onSelect={(label) => setTrimChoice(trims[trimLabels.indexOf(label)])}
          />
        )}

        {model && loading !== 'trims' && (
          <View style={styles.switchRow}>
            <Text style={{ color: colors.textDim, flex: 1 }}>
              Enter sub-model / engine manually
            </Text>
            <Switch
              value={manualTrim}
              onValueChange={setManualTrim}
              trackColor={{ true: colors.accent, false: colors.cardBorder }}
            />
          </View>
        )}

        {manualTrim && (
          <>
            <Field
              label="Sub-model / trim"
              value={trimText}
              onChangeText={setTrimText}
              placeholder="e.g. GT Premium, XLT, Touring"
            />
            <Field
              label="Engine"
              value={engineText}
              onChangeText={setEngineText}
              placeholder="e.g. 5.0L V8 (Gas)"
            />
          </>
        )}
      </Card>

      {error && <Text style={styles.error}>{error}</Text>}

      <Button title="Continue" onPress={submit} disabled={!complete} />
      <View style={{ height: spacing.xl }} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  h1: { color: colors.text, fontSize: 28, fontWeight: '800', marginBottom: spacing.xs },
  sub: { color: colors.textDim, fontSize: 15, marginBottom: spacing.lg },
  error: { color: colors.danger, marginBottom: spacing.md, textAlign: 'center' },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
});
