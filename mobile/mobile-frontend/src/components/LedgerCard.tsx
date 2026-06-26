import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, spacing, typography } from '../theme/tokens';
import { Ledger } from '../types';
import { Button } from './Button';
import { formatCurrency } from '../utils/format';

/**
 * Ledger / Minutes-of-Meeting card (PRD §10.3) — item, qty, price, currency, timestamp,
 * dual-confirm checkmarks, Download PDF button. The PDF endpoint is a backend addition
 * deferred to Abhijit (LLD §7.3); the button is wired to a placeholder handler.
 */
export function LedgerCard({
  ledger,
  onDownload,
}: {
  ledger: Ledger;
  onDownload?: () => void;
}) {
  const confirmed = ledger.state === 'CONFIRMED';
  const stateMeta = getStateMeta(ledger.state);

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.headerLeft}>
          <Ionicons name="document-lock" size={18} color={colors.brandPrimary} />
          <Text style={styles.title}>Agreement Ledger</Text>
        </View>
        <View style={[styles.statePill, { backgroundColor: stateMeta.bg }]}>
          <View style={[styles.dot, { backgroundColor: stateMeta.color }]} />
          <Text style={[styles.stateText, { color: stateMeta.color }]}>{stateMeta.label}</Text>
        </View>
      </View>

      <View style={styles.detailGrid}>
        <Detail label="Item" value={ledger.item} />
        <Detail label="Quantity" value={`${ledger.quantity} qtl`} />
        <Detail label="Price" value={`${formatCurrency(ledger.price, ledger.currency)}/qtl`} />
        <Detail
          label="Total"
          value={formatCurrency(ledger.price * ledger.quantity, ledger.currency)}
          emphasis
        />
      </View>

      <View style={styles.confirmRow}>
        <ConfirmChip label="Speaker A" done={ledger.confirmedA} />
        <ConfirmChip label="Speaker B" done={ledger.confirmedB} />
      </View>

      <Button
        label={confirmed ? 'Download MoM (PDF)' : 'Awaiting both confirmations'}
        variant={confirmed ? 'primary' : 'secondary'}
        disabled={!confirmed}
        onPress={onDownload}
        fullWidth
        icon={
          <Ionicons
            name="download"
            size={18}
            color={confirmed ? colors.white : colors.neutralFg3}
          />
        }
      />
    </View>
  );
}

function Detail({ label, value, emphasis }: { label: string; value: string; emphasis?: boolean }) {
  return (
    <View style={styles.detailCell}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={[styles.detailValue, emphasis && { color: colors.brandPrimaryDarker }]}>
        {value}
      </Text>
    </View>
  );
}

function ConfirmChip({ label, done }: { label: string; done: boolean }) {
  return (
    <View style={[styles.confirmChip, { backgroundColor: done ? colors.greenTint : colors.neutralBgHover }]}>
      <Ionicons
        name={done ? 'checkmark-circle' : 'ellipse-outline'}
        size={16}
        color={done ? colors.msGreen : colors.neutralFg3}
      />
      <Text style={[styles.confirmText, { color: done ? colors.neutralFg : colors.neutralFg2 }]}>
        {label}
      </Text>
    </View>
  );
}

function getStateMeta(state: Ledger['state']) {
  switch (state) {
    case 'CONFIRMED':
      return { label: 'Confirmed', color: colors.msGreen, bg: colors.greenTint };
    case 'AWAITING_CONFIRMATION':
      return { label: 'Pending', color: '#9A6700', bg: colors.yellowTint };
    default:
      return { label: 'Idle', color: colors.neutralFg2, bg: colors.neutralBgHover };
  }
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.neutralBg,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.neutralStroke,
    padding: spacing.l,
    gap: spacing.l,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: spacing.s },
  title: { ...typography.subtitle, color: colors.neutralFg },
  statePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.s,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  stateText: { ...typography.captionStrong },
  detailGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  detailCell: { width: '50%', marginBottom: spacing.m },
  detailLabel: { ...typography.caption, color: colors.neutralFg2, marginBottom: 2 },
  detailValue: { ...typography.subtitle, color: colors.neutralFg },
  confirmRow: { flexDirection: 'row', gap: spacing.s },
  confirmChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.s,
    borderRadius: radius.m,
  },
  confirmText: { ...typography.captionStrong },
});
