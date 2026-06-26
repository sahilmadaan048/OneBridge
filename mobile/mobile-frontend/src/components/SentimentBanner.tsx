import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, spacing, typography } from '../theme/tokens';
import { SentimentAlert } from '../types';

/**
 * Sentiment Shield banner (PRD §10.3) — ms.red left border, shield icon, dismissible.
 */
export function SentimentBanner({
  alert,
  onDismiss,
}: {
  alert: SentimentAlert;
  onDismiss?: () => void;
}) {
  return (
    <View style={styles.banner}>
      <View style={styles.iconWrap}>
        <Ionicons name="shield-half" size={20} color={colors.msRed} />
      </View>
      <View style={styles.body}>
        <Text style={styles.title}>Sentiment Shield</Text>
        <Text style={styles.advice}>{alert.advice}</Text>
      </View>
      {onDismiss ? (
        <Pressable onPress={onDismiss} hitSlop={8} style={styles.close}>
          <Ionicons name="close" size={18} color={colors.neutralFg3} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.m,
    backgroundColor: colors.redTint,
    borderRadius: radius.l,
    borderLeftWidth: 4,
    borderLeftColor: colors.msRed,
    padding: spacing.m,
  },
  iconWrap: { paddingTop: 1 },
  body: { flex: 1 },
  title: { ...typography.captionStrong, color: colors.msRed, marginBottom: 2 },
  advice: { ...typography.body, color: colors.neutralFg },
  close: { padding: 2 },
});
