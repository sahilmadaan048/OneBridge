import React from 'react';
import { View, StyleSheet } from 'react-native';
import { colors, radius } from '../theme/tokens';

/**
 * OneBridge mark — the Microsoft four-square motif with a connecting "bridge" bar,
 * representing the live bridge between two parties/languages.
 */
export function BrandLogo({ size = 28 }: { size?: number }) {
  const cell = size * 0.42;
  const gap = size * 0.16;
  return (
    <View style={{ width: size, height: size }}>
      <View style={styles.row}>
        <View style={[styles.cell, { width: cell, height: cell, backgroundColor: colors.msRed }]} />
        <View style={{ width: gap }} />
        <View style={[styles.cell, { width: cell, height: cell, backgroundColor: colors.msGreen }]} />
      </View>
      <View style={{ height: gap }} />
      <View style={styles.row}>
        <View style={[styles.cell, { width: cell, height: cell, backgroundColor: colors.brandPrimary }]} />
        <View style={{ width: gap }} />
        <View style={[styles.cell, { width: cell, height: cell, backgroundColor: colors.msYellow }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row' },
  cell: { borderRadius: radius.s },
});
