import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, spacing, typography } from '../theme/tokens';
import { CallRecord } from '../types';
import { Avatar } from './Avatar';
import { formatDuration, formatRelativeTime } from '../utils/format';

export function CallListItem({
  call,
  onPress,
}: {
  call: CallRecord;
  onPress?: () => void;
}) {
  const statusMeta = getStatusMeta(call);

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.neutralBgHover }]}
    >
      <Avatar name={call.speakerA.name} color={statusMeta.avatarColor} />
      <View style={styles.middle}>
        <Text style={styles.title} numberOfLines={1}>
          {call.title}
        </Text>
        <Text style={styles.preview} numberOfLines={1}>
          {call.preview}
        </Text>
        <View style={styles.metaRow}>
          <Ionicons name={statusMeta.icon} size={13} color={statusMeta.color} />
          <Text style={[styles.metaText, { color: statusMeta.color }]}>{statusMeta.label}</Text>
          <Text style={styles.dot}>·</Text>
          <Text style={styles.metaText}>{formatRelativeTime(call.startedAt)}</Text>
          {call.durationSec ? (
            <>
              <Text style={styles.dot}>·</Text>
              <Text style={styles.metaText}>{formatDuration(call.durationSec)}</Text>
            </>
          ) : null}
        </View>
      </View>
      {call.dealConfirmed ? (
        <View style={styles.dealBadge}>
          <Ionicons name="document-text" size={14} color={colors.brandPrimary} />
        </View>
      ) : null}
      <Ionicons name="chevron-forward" size={18} color={colors.neutralFg3} />
    </Pressable>
  );
}

function getStatusMeta(call: CallRecord) {
  if (call.status === 'missed') {
    return {
      label: 'Missed',
      color: colors.msRed,
      icon: 'close-circle' as const,
      avatarColor: colors.neutralFg3,
    };
  }
  if (call.status === 'live') {
    return {
      label: 'Live',
      color: colors.msGreen,
      icon: 'radio' as const,
      avatarColor: colors.msGreen,
    };
  }
  return {
    label: call.dealConfirmed ? 'Deal confirmed' : 'Completed',
    color: call.dealConfirmed ? colors.msGreen : colors.neutralFg2,
    icon: call.dealConfirmed ? ('checkmark-circle' as const) : ('call' as const),
    avatarColor: colors.brandPrimary,
  };
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.m,
    paddingVertical: spacing.m,
    paddingHorizontal: spacing.l,
    borderRadius: radius.l,
  },
  middle: { flex: 1, gap: 2 },
  title: { ...typography.bodyStrong, color: colors.neutralFg },
  preview: { ...typography.caption, color: colors.neutralFg2 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: 2 },
  metaText: { ...typography.caption, color: colors.neutralFg2 },
  dot: { color: colors.neutralFg3, marginHorizontal: 1 },
  dealBadge: {
    width: 30,
    height: 30,
    borderRadius: radius.pill,
    backgroundColor: colors.brandPrimaryTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
