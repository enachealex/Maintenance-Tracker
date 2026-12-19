import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, spacing } from '../theme';
import { TABS, TabKey } from './nav';

/** Tabs share a vehicle and stay below the scrollable content. */
export default function TabBar({
  active,
  onSelect,
}: {
  active: TabKey;
  onSelect: (tab: TabKey) => void;
}) {
  return (
    <View style={styles.bar} accessibilityRole="tablist">
      {TABS.map((tab) => {
        const selected = tab.key === active;
        return (
          <Pressable
            key={tab.key}
            onPress={() => { if (!selected) onSelect(tab.key); }}
            style={({ pressed }) => [styles.tab, selected && styles.activeTab, pressed && { opacity: 0.6 }]}
            accessibilityRole="tab"
            aria-selected={selected}
            accessibilityState={{ selected }}
            accessibilityLabel={tab.label}
          >
            <Text style={[styles.icon, !selected && styles.dim]}>{tab.icon}</Text>
            <Text style={[styles.label, selected ? styles.labelOn : styles.dim]}>
              {tab.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: colors.cardBorder,
    backgroundColor: colors.card,
    // Clears the home indicator on gesture-nav iPhones without pulling in a
    // safe-area dependency; web handles insets in webViewport.
    paddingBottom: Platform.OS === 'ios' ? spacing.lg : spacing.sm,
  },
  tab: {
    flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, minHeight: 58,
    borderTopWidth: 3, borderTopColor: 'transparent',
  },
  activeTab: { borderTopColor: colors.accent },
  icon: { fontSize: 20 },
  label: { fontSize: 13, fontWeight: '700' },
  labelOn: { color: colors.accent },
  dim: { color: colors.textDim },
});
