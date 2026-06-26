import React from 'react';
import { View, StyleSheet, ViewStyle } from 'react-native';
import { colors, radius, spacing, shadow } from '../theme/tokens';

interface Props {
  children: React.ReactNode;
  style?: ViewStyle;
  accentColor?: string;
  padded?: boolean;
}

export function Card({ children, style, accentColor, padded = true }: Props) {
  return (
    <View
      style={[
        styles.card,
        padded && styles.padded,
        accentColor ? { borderLeftWidth: 4, borderLeftColor: accentColor } : null,
        style,
      ]}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.neutralBg,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.neutralStroke,
    ...shadow.card,
  },
  padded: { padding: spacing.l },
});
