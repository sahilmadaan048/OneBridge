import React from 'react';
import {
  Pressable,
  Text,
  StyleSheet,
  ViewStyle,
  ActivityIndicator,
  View,
} from 'react-native';
import { colors, radius, spacing, typography } from '../theme/tokens';

type Variant = 'primary' | 'secondary' | 'subtle' | 'danger';

interface Props {
  label: string;
  onPress?: () => void;
  variant?: Variant;
  disabled?: boolean;
  loading?: boolean;
  icon?: React.ReactNode;
  style?: ViewStyle;
  fullWidth?: boolean;
}

export function Button({
  label,
  onPress,
  variant = 'primary',
  disabled,
  loading,
  icon,
  style,
  fullWidth,
}: Props) {
  const palette = getPalette(variant);
  const isDisabled = disabled || loading;

  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      style={({ pressed }) => [
        styles.base,
        { backgroundColor: palette.bg, borderColor: palette.border },
        fullWidth && styles.fullWidth,
        pressed && !isDisabled && { backgroundColor: palette.pressed },
        isDisabled && styles.disabled,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={palette.fg} />
      ) : (
        <View style={styles.content}>
          {icon ? <View style={styles.icon}>{icon}</View> : null}
          <Text style={[styles.label, { color: palette.fg }]}>{label}</Text>
        </View>
      )}
    </Pressable>
  );
}

function getPalette(variant: Variant) {
  switch (variant) {
    case 'secondary':
      return {
        bg: colors.white,
        pressed: colors.neutralBgHover,
        border: colors.neutralStroke2,
        fg: colors.neutralFg,
      };
    case 'subtle':
      return {
        bg: colors.brandPrimaryTint,
        pressed: colors.brandPrimaryLight,
        border: 'transparent',
        fg: colors.brandPrimaryDarker,
      };
    case 'danger':
      return {
        bg: colors.msRed,
        pressed: '#D63B16',
        border: 'transparent',
        fg: colors.white,
      };
    default:
      return {
        bg: colors.brandPrimary,
        pressed: colors.brandPrimaryDark,
        border: 'transparent',
        fg: colors.white,
      };
  }
}

const styles = StyleSheet.create({
  base: {
    minHeight: 48,
    paddingHorizontal: spacing.xl,
    borderRadius: radius.l,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fullWidth: { alignSelf: 'stretch' },
  disabled: { opacity: 0.45 },
  content: { flexDirection: 'row', alignItems: 'center', gap: spacing.s },
  icon: { marginRight: spacing.xxs },
  label: { ...typography.bodyStrong, fontSize: 15 },
});
