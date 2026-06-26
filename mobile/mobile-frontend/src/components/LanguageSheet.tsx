import React from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  Pressable,
  FlatList,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, spacing, typography } from '../theme/tokens';
import { LANGUAGES } from '../data/languages';

interface Props {
  visible: boolean;
  selected: string;
  title?: string;
  onSelect: (code: string) => void;
  onClose: () => void;
}

/** Bottom-sheet language picker shared across the call-setup and profile flows. */
export function LanguageSheet({ visible, selected, title = 'Choose language', onSelect, onClose }: Props) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <View style={styles.sheet}>
        <View style={styles.grabber} />
        <Text style={styles.title}>{title}</Text>
        <FlatList
          data={LANGUAGES}
          keyExtractor={(l) => l.code}
          style={styles.list}
          showsVerticalScrollIndicator={false}
          renderItem={({ item }) => {
            const active = item.code === selected;
            return (
              <Pressable
                style={[styles.row, active && styles.rowActive]}
                onPress={() => {
                  onSelect(item.code);
                  onClose();
                }}
              >
                <Text style={styles.flag}>{item.flag}</Text>
                <View style={styles.rowText}>
                  <Text style={styles.label}>{item.label}</Text>
                  <Text style={styles.native}>{item.native}</Text>
                </View>
                {active ? (
                  <Ionicons name="checkmark-circle" size={22} color={colors.brandPrimary} />
                ) : (
                  <View style={styles.codeTag}>
                    <Text style={styles.codeText}>{item.code}</Text>
                  </View>
                )}
              </Pressable>
            );
          }}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)' },
  sheet: {
    backgroundColor: colors.neutralBg,
    borderTopLeftRadius: radius.xxl,
    borderTopRightRadius: radius.xxl,
    paddingHorizontal: spacing.l,
    paddingTop: spacing.s,
    paddingBottom: spacing.xxl,
    maxHeight: '72%',
  },
  grabber: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.neutralStroke2,
    marginBottom: spacing.m,
  },
  title: { ...typography.subtitle, color: colors.neutralFg, marginBottom: spacing.s },
  list: { flexGrow: 0 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.m,
    paddingVertical: spacing.m,
    paddingHorizontal: spacing.s,
    borderRadius: radius.l,
  },
  rowActive: { backgroundColor: colors.brandPrimaryTint },
  flag: { fontSize: 24 },
  rowText: { flex: 1 },
  label: { ...typography.bodyStrong, color: colors.neutralFg },
  native: { ...typography.caption, color: colors.neutralFg2 },
  codeTag: {
    paddingHorizontal: spacing.s,
    paddingVertical: 2,
    borderRadius: radius.s,
    backgroundColor: colors.neutralBgHover,
  },
  codeText: { ...typography.captionStrong, color: colors.neutralFg2 },
});
