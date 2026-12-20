import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, ScrollView, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Button, Card, Screen } from '../../components/ui';
import { colors, spacing } from '../../theme';
import { VehicleRecord, VehiclePhoto, WheelOptions } from '../../core/types';
import { vehicleName } from '../maintenance/logic';
import { compareFitment, geometryOf, parseTireSize } from '../../core/fitment';
import { lookupOemTireSize } from '../../core/oemTires';
import { canVisualize, isUsableSize, fittedSizeOf, suggestedSizes, wheelsOf } from './logic';
import SizeControls from './SizeControls';
import { shopLinksFor } from './shop';
import { shareBuild } from './shareBuild';
import TireSizeInput from './TireSizeInput';
import WheelPreview from './WheelPreview';
import WheelControls from './WheelControls';
import PositionCard, { movement } from './PositionCard';
import { edgeChanges, optionLabel, projection, wheelLabel } from '../../core/fitment/stance';
import CalibrateScreen from './CalibrateScreen';
import { useWheelUpload } from './useWheelUpload';
import { usePhotoUri } from './usePhotoUri';
import { persistVehiclePhoto } from '../../core/photoStore';

export default function WheelsTab({
  selected,
  onBack,
  onSetPhoto,
  onSetPlacardSize,
  onSetFittedSize,
  onAddBuild,
  onRemoveBuild,
  onTrackBuild,
}: {
  selected: VehicleRecord;
  onBack: () => void;
  onSetPhoto: (vehicleId: string, photo: VehiclePhoto) => void;
  onSetPlacardSize: (vehicleId: string, size: string) => void;
  /** Edit the current size; recalibrates the render from the traced circle. */
  onSetFittedSize: (vehicleId: string, size: string) => void;
  onAddBuild: (vehicleId: string, tireSize: string, options?: WheelOptions) => void;
  onRemoveBuild: (vehicleId: string, buildId: string) => void;
  /** A purchased set becomes a tracked rotation item in the Maintenance tab. */
  onTrackBuild: (vehicleId: string, tireSize: string) => void;
}) {
  const { width: winWidth } = useWindowDimensions();
  const [calibrating, setCalibrating] = useState(false);
  const [wheelForm, setWheelForm] = useState(0);
  const [candidate, setCandidate] = useState('');
  const [options, setOptions] = useState<WheelOptions>();
  const [before, setBefore] = useState(false);
  const [focus, setFocus] = useState<number>();
  const [editing, setEditing] = useState(false);
  const [sizeDraft, setSizeDraft] = useState('');
  const [factoryDraft, setFactoryDraft] = useState('');
  const [failedUri, setFailedUri] = useState<string>();
  const photo = selected.wheels?.photo;
  const url = usePhotoUri(photo?.uri);
  const onPreviewError = useCallback(() => setFailedUri(photo?.uri), [photo?.uri]);
  const missing = !!photo && (url === null || failedUri === photo.uri);
  const [availableWidth, setAvailableWidth] = useState<number>();
  const setProposed = (size: string) => { setCandidate(size); setBefore(false); };
  const [notice, setNotice] = useState<string | null>(null);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

  const noticeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(noticeTimer.current), []);
  const flash = (msg: string) => {
    clearTimeout(noticeTimer.current);
    setNotice(msg);
    noticeTimer.current = setTimeout(() => setNotice(null), 2500);
  };

  // First open for a vehicle with no recorded factory size: pre-fill it from
  // the curated fitment table. A suggestion to edit, never a lock — the
  // field stays editable and the hint points at the door placard.
  useEffect(() => {
    if (wheelsOf(selected).placardTireSize) return;
    const oem = lookupOemTireSize(selected.vehicle);
    if (oem) onSetPlacardSize(selected.id, oem);
    // Re-running on data changes would fight the user clearing the field.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected.id]);

  const wheels = wheelsOf(selected);
  const fitted = fittedSizeOf(selected);
  const proposed = candidate || (options ? fitted ?? '' : '');
  const wheel = options?.wheel ?? photo?.fittedWheel;
  const buildOptions = wheel ? { ...options, wheel } : options;

  const upload = useWheelUpload(options?.upload, value => {
    if (!photo) return;
    onSetPhoto(selected.id, { ...photo, upload: value });
    setOptions({ wheel: options?.wheel, upload: value });
    setBefore(false);
  });
  const awaitingWheel = !!options?.upload && !upload.face;
  const rendered = upload.face ? { ...options, face: upload.face } : options;

  if (calibrating) {
    return (
      <CalibrateScreen
        initialFittedSize={fitted ?? ''}
        existing={photo && url && !missing ? { photo, url } : undefined}
        onDone={async (next) => {
          const uri = next.uri === photo?.uri ? next.uri : await persistVehiclePhoto(selected.id, next.uri);
          const samePhoto = next.uri === photo?.uri;
          onSetPhoto(selected.id, { ...next, uri, fittedWheel: photo?.fittedWheel, upload: photo?.upload,
            outward: samePhoto ? photo?.outward : undefined });
          if (!samePhoto) { setOptions(undefined); setCandidate(''); }
          setFailedUri(undefined);
          setBefore(false);
          setFocus(undefined);
          setCalibrating(false);
        }}
        onCancel={() => setCalibrating(false)}
      />
    );
  }

  const ready = canVisualize(selected) && !missing;
  const previewWidth = Math.max(1, Math.min(availableWidth ?? winWidth - spacing.md * 2, 820));
  const fittedSize = fitted ? parseTireSize(fitted) : null;
  const proposedSize = isUsableSize(proposed) ? parseTireSize(proposed) : null;

  // The factory size is the comparison baseline when we have one — that's
  // what "is this bigger than stock" means. Without it, deltas are relative
  // to whatever is on the car now.
  const factoryRaw = wheels.placardTireSize?.trim() || null;
  const factorySize = factoryRaw && isUsableSize(factoryRaw) ? parseTireSize(factoryRaw) : null;
  const baselineSize = factorySize ?? fittedSize;
  const baselineName = factorySize ? `factory ${factoryRaw}` : `current ${fitted}`;
  // With nothing being tried, current-vs-factory is still worth a card when
  // the two differ — that's the "what am I already running" answer.
  const currentDiffers =
    !!factorySize && !!fittedSize && !!fitted && factoryRaw !== fitted.trim();
  const compareTarget = proposedSize ?? (currentDiffers ? fittedSize : null);
  const compareTitle = proposedSize
    ? `${proposed.trim()} vs ${baselineName}`
    : `current ${fitted} vs factory ${factoryRaw}`;
  const comparison =
    baselineSize && compareTarget
      ? compareFitment({ oeTire: baselineSize, proposedTire: compareTarget,
          oeWheel: photo?.fittedWheel && fittedSize ? { ...photo.fittedWheel, diameterIn: fittedSize.rimDiameterIn } : undefined,
          proposedWheel: wheel ? { ...wheel, diameterIn: compareTarget.rimDiameterIn } : undefined })
      : null;

  const changes = photo?.fittedWheel && fittedSize && proposedSize
    ? edgeChanges(fittedSize, proposedSize, projection(photo, options)) : null;
  return (
    <Screen topPadding={56} scrollRef={scrollRef}>
      <Pressable
        onPress={onBack}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Back to garage"
        style={({ pressed }) => [styles.backButton, pressed && { opacity: 0.7 }]}
      >
        <Text style={styles.backArrow}>‹</Text>
        <Text style={styles.backText}>Garage</Text>
      </Pressable>

      <Text style={styles.h1}>{vehicleName(selected)}</Text>
      <Text style={styles.sub}>{selected.vehicle.trim} · {selected.vehicle.engine}</Text>

      {!ready ? (
        <Card style={styles.setupCard}>
          <Text style={styles.setupTitle}>{missing ? 'Reattach your photo' : photo ? 'Check your alignment' : 'Preview tires on your car'}</Text>
          <Text style={styles.setupBody}>
            {missing ? 'This device has no copy of the photo. Your saved builds are still here.'
              : 'Choose a side view, line up the rings with your wheels and try a size. Photos stay on this device.'}
          </Text>
          <Button title={missing ? 'Reattach photo' : photo ? 'Adjust alignment' : 'Add a photo'}
            disabled={!!photo && url === undefined} onPress={() => setCalibrating(true)} />
          {!!wheels.placardTireSize && <Text style={styles.setupBody}>
            Suggested factory size · {wheels.placardTireSize}. Check the size printed on your tires.
          </Text>}
        </Card>
      ) : (
        <>
          <View style={styles.previewBlock}>
            <View style={styles.centerRow}
              onLayout={(e) => setAvailableWidth(e.nativeEvent.layout.width)}>
              {url && photo ? (
                <WheelPreview key={url} uri={url} photo={photo} focus={focus} options={rendered} onError={onPreviewError}
                  proposedSize={!before && !awaitingWheel && proposedSize ? proposed : null} width={previewWidth} />
              ) : <Text style={styles.setupBody}>Loading photo…</Text>}
            </View>
            <View style={[styles.actionRow, { marginTop: 8 }]}>
              {['Original', 'Preview'].map((label, i) => {
                const selectedMode = i === 0 ? before || !proposedSize : !before && !!proposedSize;
                const size = i === 0 ? fittedSize : proposedSize;
                const detail = i === 0 ? (photo?.fittedWheel && wheelLabel(photo.fittedWheel))
                  : proposedSize && optionLabel(buildOptions);
                return <Pressable key={label} accessibilityRole="button"
                  accessibilityState={{ selected: selectedMode, disabled: i === 1 && !proposedSize }}
                  disabled={i === 1 && !proposedSize} onPress={() => setBefore(i === 0)}
                  style={[styles.mode, selectedMode && styles.activeMode]}>
                  <Text style={styles.compareTitle}>{label}</Text>
                  <Text style={styles.modeSize}>{i === 0 ? fitted : proposedSize ? proposed : 'Choose size'}</Text>
                  {size && <Text style={styles.detail}>{geometryOf(size).overallDiameterIn.toFixed(1)}″ tall</Text>}
                  {!!detail && <Text style={styles.detail}>{detail}</Text>}
                </Pressable>;
              })}
            </View>
            <View style={styles.tools}>
              {['Full photo', 'Wheel 1', ...(photo?.calibration.secondWheel ? ['Wheel 2'] : [])].map((label, i) =>
                <Pressable accessibilityRole="button" key={label} style={styles.tool}
                  onPress={() => setFocus(i ? i - 1 : undefined)}>
                  <Text style={{ color: (focus ?? -1) === i - 1 ? colors.text : colors.textDim }}>{label}</Text>
                </Pressable>)}
              <Pressable accessibilityRole="button" style={styles.tool} disabled={!url} onPress={() => setCalibrating(true)}>
                <Text style={styles.chipText}>Align</Text>
              </Pressable>
            </View>
          </View>

          {awaitingWheel && <Text style={styles.warning}>
            {upload.missing ? 'Wheel photo unavailable on this device. Open Wheels to replace it or use the original.' : 'Loading wheel photo…'}
          </Text>}
          {changes?.stance && !before && (
            <View style={styles.position}>
              <Text style={styles.detail}>Outer edge</Text>
              <Text style={{ color: '#62F5D1', fontWeight: '600' }}>Tire · {movement(changes.tireOuter)}</Text>
              <Text style={{ color: '#FFBC55', fontWeight: '600' }}>Rim · {movement(changes.stance.pokeDeltaMm)}</Text>
            </View>
          )}
          {options?.wheel && !photo?.fittedWheel &&
            <Text style={styles.warning}>Enter the fitted wheel under Wheels to see this build’s offset.</Text>}
          {fittedSize && photo && <SizeControls key={wheelForm} fitted={fittedSize} proposed={candidate} onChange={setProposed}
            onReset={() => { setWheelForm(n => n + 1); setOptions(undefined); setProposed(''); }}
            wheels={<WheelControls upload={upload} photo={photo} options={options}
              onPhoto={next => { onSetPhoto(selected.id, next); setBefore(false); }}
              onChange={next => { setOptions(optionLabel(next) ? next : undefined); setBefore(false); }} />} />}
          {photo && fittedSize && proposedSize && photo.fittedWheel &&
            <PositionCard photo={photo} fitted={fittedSize} proposed={proposedSize} options={options} />}
          {fitted && suggestedSizes(fitted).length > 0 && (
            <View style={styles.chipRow}>
              {suggestedSizes(fitted).map((sz) => (
                <Pressable
                  key={sz}
                  onPress={() => setProposed(sz)}
                  accessibilityRole="button"
                  accessibilityLabel={`Try size ${sz}`}
                  style={({ pressed }) => [styles.chip, pressed && { opacity: 0.6 }]}
                >
                  <Text style={styles.chipText}>{sz}</Text>
                </Pressable>
              ))}
            </View>
          )}

          {editing ? (
            <Card>
              <TireSizeInput bySize label="Current tire size" value={sizeDraft} onChangeText={setSizeDraft} />
              <TireSizeInput bySize label="Factory tire size (optional)" value={factoryDraft} onChangeText={setFactoryDraft} />
              <View style={styles.actionRow}>
                <Button title="Cancel" size="compact" variant="ghost" onPress={() => setEditing(false)} />
                <Button title="Save sizes" size="compact"
                  disabled={!isUsableSize(sizeDraft) || (!!factoryDraft.trim() && !isUsableSize(factoryDraft))}
                  onPress={() => {
                    if (factoryDraft.trim() !== (factoryRaw ?? '')) onSetPlacardSize(selected.id, factoryDraft.trim());
                    if (sizeDraft.trim() !== fitted) onSetFittedSize(selected.id, sizeDraft.trim());
                    setEditing(false);
                  }} />
              </View>
            </Card>
          ) : (
            <Pressable accessibilityRole="button" style={[styles.row, { marginBottom: 18 }]} onPress={() => {
              setSizeDraft(fitted ?? '');
              setFactoryDraft(factoryRaw ?? '');
              setEditing(true);
            }}>
              <Text style={styles.rowLabel}>Fitted {fitted}</Text><Text style={styles.chipText}>Edit sizes</Text>
            </Pressable>
          )}
          {comparison && (
            <Card style={styles.numbers}>
              <Text style={styles.compareTitle}>{compareTitle}</Text>
              <Row
                label="Overall diameter"
                value={`${comparison.diameterDeltaMm >= 0 ? '+' : ''}${comparison.diameterDeltaMm.toFixed(0)}mm (${comparison.diameterDeltaPercent >= 0 ? '+' : ''}${comparison.diameterDeltaPercent.toFixed(1)}%)`}
              />
              <Row
                label="Section width"
                value={`${comparison.sectionWidthDeltaMm >= 0 ? '+' : ''}${comparison.sectionWidthDeltaMm.toFixed(0)}mm`}
              />
              <Row
                label="Sidewall"
                value={`${comparison.sidewallDeltaMm >= 0 ? '+' : ''}${comparison.sidewallDeltaMm.toFixed(0)}mm`}
              />
              <Row
                label="Speedometer"
                value={
                  Math.abs(comparison.speedometerErrorPercent) < 0.1
                    ? 'unchanged'
                    : `reads ${comparison.speedometerErrorPercent > 0 ? 'low' : 'high'} by ${Math.abs(comparison.speedometerErrorPercent).toFixed(1)}%`
                }
              />
              {comparison.warnings.map((w) => (
                <Text
                  key={w.code}
                  style={[styles.warning, w.level === 'critical' && { color: colors.danger }]}
                >
                  {w.level === 'critical' ? '⚠️' : 'ℹ️'} {w.message}
                </Text>
              ))}
              {comparison.warnings.length === 0 && (
                <Text style={styles.clean}>No diameter warnings for this size.</Text>
              )}
            </Card>
          )}

          {proposedSize && (
            <View style={styles.actionRow}>
              <View style={styles.action}>
                <Button
                  title="💾 Save build"
                  disabled={awaitingWheel || upload.busy}
                  variant="ghost"
                  onPress={() => {
                    onAddBuild(selected.id, proposed, buildOptions);
                    flash('Saved to your builds.');
                  }}
                />
              </View>
              <View style={styles.action}>
                <Button
                  title="📤 Share"
                  disabled={before || !url || awaitingWheel || upload.busy}
                  variant="ghost"
                  onPress={async () => {
                    const result = await shareBuild(wheels.photo!, proposed,
                      upload.face ? { ...buildOptions, face: upload.face } : buildOptions);
                    if (result === 'downloaded') flash('Image saved — check your downloads.');
                    else if (result === 'failed') flash("Couldn't share the image.");
                  }}
                />
              </View>
            </View>
          )}

          {notice && <Text style={styles.notice}>{notice}</Text>}

          {proposedSize && shopLinksFor(proposed).length > 0 && (
            <View style={styles.shopBlock}>
              <Text style={styles.sectionTitle}>Shop this size</Text>
              <View style={styles.actionRow}>
                {shopLinksFor(proposed).map((link) => (
                  <View key={link.retailer} style={styles.action}>
                    <Button
                      title={link.retailer}
                      variant="ghost"
                      onPress={() => Linking.openURL(link.url).catch(() => {})}
                    />
                  </View>
                ))}
              </View>
              <Text style={styles.shopHint}>
                Opens the retailer's search for {proposed}. Nothing about you is sent — the
                link only carries the size.
              </Text>
            </View>
          )}

          {wheels.builds.length > 0 && (
            <View style={styles.buildsBlock}>
              <Text style={styles.sectionTitle}>Saved builds</Text>
              {wheels.builds.map((b) => (
                <Card key={b.id} style={styles.buildCard}>
                  <Pressable
                    onPress={() => {
                      setWheelForm(n => n + 1);
                      setOptions(b.options);
                      setProposed(b.tireSize);
                      scrollRef.current?.scrollTo({ y: 0, animated: true });
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={['Preview saved build', b.name, optionLabel(b.options)].filter(Boolean).join(' ')}
                    style={({ pressed }) => [styles.buildMain, pressed && { opacity: 0.6 }]}
                  >
                    <Text style={styles.buildName}>{b.name}</Text>
                    <Text style={styles.buildMeta}>{optionLabel(b.options) || 'Tap to preview ' + b.tireSize}</Text>
                  </Pressable>
                  <View style={styles.actionRow}>
                    <View style={styles.action}>
                      <Button
                        title="Track rotations"
                        variant="ghost"
                        onPress={() => {
                          onTrackBuild(selected.id, b.tireSize);
                          flash('Added to Maintenance — rotations every 5,000 mi.');
                        }}
                      />
                    </View>
                    <View style={styles.action}>
                      <Button
                        title="Remove"
                        variant="ghost"
                        onPress={() => {
                          const key = options?.upload?.uri;
                          if (key && key !== photo?.upload?.uri &&
                              !wheels.builds.some(item => item.id !== b.id && item.options?.upload?.uri === key)) {
                            setOptions(undefined);
                            setWheelForm(n => n + 1);
                          }
                          onRemoveBuild(selected.id, b.id);
                        }}
                      />
                    </View>
                  </View>
                </Card>
              ))}
            </View>
          )}

          <Text style={styles.fittedNote}>
            Angled previews estimate movement from your sizes and the rim angle. One setup applies to both visible wheels.
          </Text>
          <Text style={styles.disclaimer}>
            This preview cannot confirm fitment or safety. Before
            buying, confirm load rating, clearance, and fit for your exact vehicle with a
            professional installer.
          </Text>
          <Button title="Redo photo or scale" variant="ghost" onPress={() => setCalibrating(true)} />
        </>
      )}
      <View style={{ height: spacing.xl }} />
    </Screen>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>{value}</Text>
    </View>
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
  h1: { color: colors.text, fontSize: 28, fontWeight: '800', marginBottom: spacing.xs },
  sub: { color: colors.textDim, fontSize: 15, marginBottom: spacing.lg },
  centerRow: { alignItems: 'center' },
  setupCard: { marginTop: spacing.md, gap: spacing.sm },
  setupTitle: { color: colors.text, fontSize: 16, fontWeight: '800' },
  setupBody: { color: colors.textDim, fontSize: 14, lineHeight: 20, marginBottom: spacing.sm },
  previewBlock: { marginBottom: spacing.sm },
  mode: { flex: 1, borderWidth: 1, borderColor: colors.cardBorder, borderRadius: 12, padding: 10 },
  activeMode: { backgroundColor: colors.accentSoft, borderColor: colors.accent },
  detail: { fontSize: 12, color: colors.textDim, marginTop: 2 },
  position: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between', alignItems: 'center' },
  modeSize: { color: colors.text, fontWeight: '700', fontSize: 16 },
  tools: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap' },
  tool: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 5 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.md },
  chip: {
    borderWidth: 1,
    borderColor: colors.cardBorder,
    backgroundColor: colors.accentSoft,
    borderRadius: 999,
    paddingVertical: 6,
    paddingHorizontal: spacing.md,
  },
  chipText: { color: colors.text, fontSize: 13, fontWeight: '700' },
  numbers: { gap: spacing.xs, marginBottom: spacing.md },
  compareTitle: {
    color: colors.textDim,
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 2,
  },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  rowLabel: { color: colors.textDim, fontSize: 13 },
  rowValue: { color: colors.text, fontSize: 14, fontWeight: '700' },
  warning: { color: colors.warn, fontSize: 13, lineHeight: 18, marginTop: spacing.xs },
  clean: { color: colors.ok, fontSize: 13, marginTop: spacing.xs },
  fittedNote: { color: colors.textDim, fontSize: 12, textAlign: 'center', marginBottom: spacing.sm },
  actionRow: { flexDirection: 'row', gap: spacing.sm },
  action: { flex: 1 },
  notice: { color: colors.ok, fontSize: 13, textAlign: 'center', marginTop: spacing.xs },
  sectionTitle: { color: colors.text, fontSize: 16, fontWeight: '800', marginBottom: spacing.sm },
  shopBlock: { marginTop: spacing.lg },
  shopHint: { color: colors.textDim, fontSize: 12, marginTop: spacing.xs, lineHeight: 17 },
  buildsBlock: { marginTop: spacing.lg, marginBottom: spacing.sm },
  buildCard: { gap: spacing.sm },
  buildMain: {},
  buildName: { color: colors.text, fontSize: 15, fontWeight: '800' },
  buildMeta: { color: colors.textDim, fontSize: 13, marginTop: 2 },
  disclaimer: {
    color: colors.textDim,
    fontSize: 11,
    lineHeight: 16,
    textAlign: 'center',
    marginBottom: spacing.sm,
    opacity: 0.85,
  },
});
