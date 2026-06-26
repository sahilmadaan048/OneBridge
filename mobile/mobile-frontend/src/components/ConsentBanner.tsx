import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, spacing, typography } from '../theme/tokens';

/**
 * Consent banner (PRD §6.2 Privacy) — explicit notice that the call is
 * translated/recorded. Mirrors the Teams Interpreter consent model.
 */
export function ConsentBanner() {
  return (
    <View style={styles.banner}>
      <Ionicons name="lock-closed" size={14} color={colors.neutralFg2} />
      <Text style={styles.text}>
        This call is translated & recorded by OneBridge. Both parties are notified.
        Voice simulation is opt-in.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.s,
    backgroundColor: colors.neutralBgHover,
    borderRadius: radius.m,
    paddingVertical: spacing.s,
    paddingHorizontal: spacing.m,
  },
  text: { ...typography.caption, color: colors.neutralFg2, flex: 1 },
});
