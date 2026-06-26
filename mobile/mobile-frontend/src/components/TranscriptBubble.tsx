import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { colors, radius, spacing, typography } from '../theme/tokens';
import { TranscriptLine } from '../types';
import { formatClockTime } from '../utils/format';
import { Chip } from './Chip';

/**
 * Per-speaker transcript bubble (PRD §10.3 Live Transcript pane).
 * Speaker A (Hindi) aligns left, Speaker B (English) aligns right.
 * Shows original text + the OneBridge translation beneath it.
 */
export function TranscriptBubble({ line }: { line: TranscriptLine }) {
  const isA = line.speaker === 'A';
  const accent = isA ? colors.brandPrimary : colors.msGreen;

  return (
    <View style={[styles.row, isA ? styles.left : styles.right]}>
      <View style={styles.headerRow}>
        <Text style={[styles.name, { color: accent }]}>{line.name}</Text>
        <Chip
          label={line.lang}
          color={accent}
          bg={isA ? colors.brandPrimaryTint : colors.greenTint}
        />
        <Text style={styles.time}>{formatClockTime(line.timestamp)}</Text>
      </View>

      <View
        style={[
          styles.bubble,
          isA ? styles.bubbleLeft : styles.bubbleRight,
          { borderColor: line.final ? colors.neutralStroke : colors.brandPrimaryLight },
          !line.final && styles.interim,
        ]}
      >
        <Text style={styles.original}>{line.text}</Text>

        {line.translated ? (
          <View style={styles.translationBlock}>
            <View style={[styles.divider, { backgroundColor: accent }]} />
            <View style={{ flex: 1 }}>
              <Text style={styles.translationLabel}>
                OneBridge · {line.translatedLang}
              </Text>
              <Text style={styles.translated}>{line.translated}</Text>
            </View>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { marginBottom: spacing.l, maxWidth: '92%' },
  left: { alignSelf: 'flex-start' },
  right: { alignSelf: 'flex-end' },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.s,
    marginBottom: spacing.xs,
    paddingHorizontal: spacing.xs,
  },
  name: { ...typography.captionStrong },
  time: { ...typography.caption, color: colors.neutralFg3 },
  bubble: {
    backgroundColor: colors.neutralBg,
    borderWidth: 1,
    borderRadius: radius.xl,
    padding: spacing.m,
  },
  bubbleLeft: { borderTopLeftRadius: radius.s },
  bubbleRight: { borderTopRightRadius: radius.s, backgroundColor: colors.neutralBgAlt },
  interim: { opacity: 0.7, borderStyle: 'dashed' },
  original: { ...typography.body, color: colors.neutralFg },
  translationBlock: {
    flexDirection: 'row',
    marginTop: spacing.s,
    gap: spacing.s,
  },
  divider: { width: 3, borderRadius: radius.pill },
  translationLabel: {
    ...typography.caption,
    color: colors.neutralFg3,
    marginBottom: 2,
  },
  translated: { ...typography.bodyStrong, color: colors.brandPrimaryDarker },
});
