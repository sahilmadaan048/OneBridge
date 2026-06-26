/**
 * Microsoft OneBridge — Shared Design Tokens
 * Based on Microsoft Fluent 2 + the Microsoft brand palette (PRD §10).
 * This single token file is intended to be shared across React Native (Expo),
 * React web, and desktop surfaces.
 */

export const colors = {
  // Brand
  brandPrimary: '#0078D4', // Microsoft Blue — primary actions, links, active states
  brandPrimaryDark: '#106EBE', // Hover / pressed primary
  brandPrimaryDarker: '#005A9E', // Active primary
  brandPrimaryLight: '#DEECF9', // Tint background for primary surfaces
  brandPrimaryTint: '#EFF6FC',

  // Microsoft accent colors
  msRed: '#F25022', // Alerts / Sentiment Shield warning accent
  msGreen: '#7FBA00', // Success / deal confirmed
  msBlue: '#00A4EF', // Info / fact-check whisper
  msYellow: '#FFB900', // Caution / pending confirmation

  // Neutrals
  neutralFg: '#201F1E', // Primary text
  neutralFg2: '#605E5C', // Secondary text
  neutralFg3: '#8A8886', // Tertiary text / placeholders
  neutralBg: '#FFFFFF', // Surface
  neutralBgAlt: '#FAF9F8', // App background
  neutralBgHover: '#F3F2F1',
  neutralStroke: '#EDEBE9', // Dividers, card borders
  neutralStroke2: '#E1DFDD',

  // Dark
  darkBg: '#1B1A19',

  // Semantic tints
  redTint: '#FDE7E9',
  greenTint: '#EAF6E3',
  blueTint: '#E5F6FE',
  yellowTint: '#FFF4CE',

  white: '#FFFFFF',
  black: '#000000',
} as const;

export const spacing = {
  xxs: 2,
  xs: 4,
  s: 8,
  m: 12,
  l: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
  huge: 48,
} as const;

export const radius = {
  s: 4,
  m: 6,
  l: 8,
  xl: 12,
  xxl: 16,
  pill: 999,
} as const;

/** Fluent type ramp (PRD §10.2) */
export const typography = {
  display: { fontSize: 28, fontWeight: '600' as const, lineHeight: 36 },
  title: { fontSize: 20, fontWeight: '600' as const, lineHeight: 28 },
  subtitle: { fontSize: 16, fontWeight: '600' as const, lineHeight: 22 },
  body: { fontSize: 14, fontWeight: '400' as const, lineHeight: 20 },
  bodyStrong: { fontSize: 14, fontWeight: '600' as const, lineHeight: 20 },
  caption: { fontSize: 12, fontWeight: '400' as const, lineHeight: 16 },
  captionStrong: { fontSize: 12, fontWeight: '600' as const, lineHeight: 16 },
} as const;

export const shadow = {
  card: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 2,
  },
  raised: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.12,
    shadowRadius: 16,
    elevation: 6,
  },
} as const;

export const theme = { colors, spacing, radius, typography, shadow };
export type Theme = typeof theme;
