import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, spacing, typography } from '../theme/tokens';
import { FactCheckAlert } from '../types';
import { formatCurrency } from '../utils/format';

/**
 * Fact-Check whisper card (PRD §10.3) — ms.blue accent, "This is OneBridge" header,
 * claimed vs market value.
 */
export function FactCheckCard({ alert }: { alert: FactCheckAlert }) {
  const overstated = alert.claimed > alert.marketPrice;
  const diffPct = Math.round(
    (Math.abs(alert.claimed - alert.marketPrice) / alert.marketPrice) * 100
  );

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Ionicons name="sparkles" size={16} color={colors.msBlue} />
        <Text style={styles.headerText}>This is OneBridge</Text>
      </View>

      <Text style={styles.lead}>
        The price quoted for <Text style={styles.item}>{alert.item}</Text> looks off
        by about {diffPct}%.
      </Text>

      <View style={styles.compareRow}>
        <View style={styles.compareCol}>
          <Text style={styles.compareLabel}>Claimed</Text>
          <Text style={[styles.compareValue, { color: colors.msRed }]}>
            {formatCurrency(alert.claimed, alert.currency)}
          </Text>
        </View>
        <Ionicons
          name={overstated ? 'arrow-down' : 'arrow-up'}
          size={18}
          color={colors.neutralFg3}
        />
        <View style={styles.compareCol}>
          <Text style={styles.compareLabel}>Market</Text>
          <Text style={[styles.compareValue, { color: colors.msGreen }]}>
            {formatCurrency(alert.marketPrice, alert.currency)}
          </Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.blueTint,
    borderRadius: radius.l,
    borderLeftWidth: 4,
    borderLeftColor: colors.msBlue,
    padding: spacing.m,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginBottom: spacing.s },
  headerText: { ...typography.captionStrong, color: colors.msBlue, letterSpacing: 0.3 },
  lead: { ...typography.body, color: colors.neutralFg, marginBottom: spacing.m },
  item: { ...typography.bodyStrong, color: colors.neutralFg },
  compareRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.white,
    borderRadius: radius.m,
    padding: spacing.m,
  },
  compareCol: { alignItems: 'center', flex: 1 },
  compareLabel: { ...typography.caption, color: colors.neutralFg2, marginBottom: 2 },
  compareValue: { ...typography.subtitle },
});
