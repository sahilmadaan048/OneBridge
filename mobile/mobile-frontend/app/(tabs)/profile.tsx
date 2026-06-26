import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  Switch,
  TextInput,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, spacing, typography, shadow } from '../../src/theme/tokens';
import { Avatar } from '../../src/components/Avatar';
import { LanguageSheet } from '../../src/components/LanguageSheet';
import { useSettings } from '../../src/store/settings';
import { getLanguage } from '../../src/data/languages';
import { PERSONAS } from '../../src/data/personas';
import { FeatureKey } from '../../src/types';

const FEATURE_ROWS: {
  key: FeatureKey;
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  desc: string;
  color: string;
  bg: string;
}[] = [
  {
    key: 'transcription',
    icon: 'text',
    title: 'Transcription',
    desc: 'Show live captions of the conversation.',
    color: colors.brandPrimary,
    bg: colors.brandPrimaryTint,
  },
  {
    key: 'oneBridgeSuggestion',
    icon: 'sparkles',
    title: 'OneBridge suggestion',
    desc: 'Verify claims and whisper live fact-checks.',
    color: colors.msBlue,
    bg: colors.blueTint,
  },
  {
    key: 'heyOneBridge',
    icon: 'mic',
    title: 'Hey OneBridge',
    desc: 'Summon the agent mid-call to ask anything.',
    color: colors.msGreen,
    bg: colors.greenTint,
  },
  {
    key: 'meetingTranscript',
    icon: 'document-lock',
    title: 'Meeting transcript',
    desc: 'Record the agreement ledger & MoM log.',
    color: colors.msRed,
    bg: colors.redTint,
  },
];

export default function ProfileScreen() {
  const insets = useSafeAreaInsets();
  const { myLanguage, setMyLanguage, myPhone, setMyPhone, features, toggleFeature, personaId, setPersonaId } =
    useSettings();
  const [langSheet, setLangSheet] = useState(false);

  const myLang = getLanguage(myLanguage);

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.s }]}>
        <Text style={styles.headerTitle}>Profile</Text>
      </View>

      <ScrollView
        contentContainerStyle={{ paddingBottom: spacing.huge }}
        showsVerticalScrollIndicator={false}
      >
        {/* Identity card */}
        <View style={styles.identity}>
          <Avatar name="You" size={56} color={colors.brandPrimary} />
          <View style={{ flex: 1 }}>
            <Text style={styles.identityName}>You</Text>
            <Text style={styles.identityTag}>Speak freely. Understand instantly. Trust everything.</Text>
          </View>
        </View>

        {/* My language */}
        <Text style={styles.sectionTitle}>My language</Text>
        <Pressable style={styles.card} onPress={() => setLangSheet(true)}>
          <View style={[styles.rowIcon, { backgroundColor: colors.brandPrimaryTint }]}>
            <Text style={styles.langFlag}>{myLang.flag}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.rowTitle}>{myLang.label}</Text>
            <Text style={styles.rowDesc}>
              You speak {myLang.native} · others hear you in their language
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.neutralFg3} />
        </Pressable>

        {/* My phone number — used as Speaker A when starting a bridge call */}
        <Text style={styles.sectionTitle}>My phone number</Text>
        <Text style={styles.sectionHint}>
          OneBridge calls this number as Speaker A when you start a bridge call.
        </Text>
        <View style={styles.card}>
          <View style={[styles.rowIcon, { backgroundColor: colors.brandPrimaryTint }]}>
            <Ionicons name="call" size={18} color={colors.brandPrimary} />
          </View>
          <TextInput
            style={styles.phoneInput}
            placeholder="+91 98765 43210"
            placeholderTextColor={colors.neutralFg3}
            keyboardType="phone-pad"
            value={myPhone}
            onChangeText={setMyPhone}
          />
        </View>

        {/* Features */}
        <Text style={styles.sectionTitle}>Features</Text>
        <View style={styles.group}>
          {FEATURE_ROWS.map((f, i) => (
            <View
              key={f.key}
              style={[styles.featureRow, i < FEATURE_ROWS.length - 1 && styles.rowDivider]}
            >
              <View style={[styles.rowIcon, { backgroundColor: f.bg }]}>
                <Ionicons name={f.icon} size={18} color={f.color} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle}>{f.title}</Text>
                <Text style={styles.rowDesc}>{f.desc}</Text>
              </View>
              <Switch
                value={features[f.key]}
                onValueChange={() => toggleFeature(f.key)}
                trackColor={{ false: colors.neutralStroke2, true: colors.brandPrimary }}
                thumbColor={colors.white}
              />
            </View>
          ))}
        </View>

        {/* Persona */}
        <Text style={styles.sectionTitle}>Voice persona</Text>
        <Text style={styles.sectionHint}>
          The voice the other party hears for your translated speech.
        </Text>
        <View style={styles.group}>
          {PERSONAS.map((p, i) => {
            const active = p.id === personaId;
            return (
              <Pressable
                key={p.id}
                style={[styles.personaRow, i < PERSONAS.length - 1 && styles.rowDivider]}
                onPress={() => setPersonaId(p.id)}
              >
                <View
                  style={[
                    styles.rowIcon,
                    { backgroundColor: active ? colors.brandPrimaryTint : colors.neutralBgHover },
                  ]}
                >
                  <Ionicons
                    name={p.icon as keyof typeof Ionicons.glyphMap}
                    size={18}
                    color={active ? colors.brandPrimary : colors.neutralFg2}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle}>{p.name}</Text>
                  <Text style={styles.rowDesc}>{p.accent} · {p.description}</Text>
                </View>
                <Ionicons
                  name={active ? 'radio-button-on' : 'radio-button-off'}
                  size={22}
                  color={active ? colors.brandPrimary : colors.neutralStroke2}
                />
              </Pressable>
            );
          })}
        </View>
      </ScrollView>

      <LanguageSheet
        visible={langSheet}
        selected={myLanguage}
        title="My language"
        onSelect={setMyLanguage}
        onClose={() => setLangSheet(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.neutralBgAlt },
  header: {
    backgroundColor: colors.neutralBg,
    paddingHorizontal: spacing.l,
    paddingBottom: spacing.m,
    borderBottomWidth: 1,
    borderBottomColor: colors.neutralStroke,
  },
  headerTitle: { ...typography.title, color: colors.neutralFg },
  identity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.m,
    margin: spacing.l,
    padding: spacing.l,
    backgroundColor: colors.neutralBg,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.neutralStroke,
    ...shadow.card,
  },
  identityName: { ...typography.subtitle, color: colors.neutralFg },
  identityTag: { ...typography.caption, color: colors.neutralFg2, marginTop: 2, lineHeight: 16 },
  sectionTitle: {
    ...typography.subtitle,
    color: colors.neutralFg,
    paddingHorizontal: spacing.l,
    marginTop: spacing.l,
    marginBottom: spacing.s,
  },
  sectionHint: {
    ...typography.caption,
    color: colors.neutralFg2,
    paddingHorizontal: spacing.l,
    marginTop: -spacing.xs,
    marginBottom: spacing.s,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.m,
    marginHorizontal: spacing.l,
    padding: spacing.m,
    backgroundColor: colors.neutralBg,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.neutralStroke,
    ...shadow.card,
  },
  group: {
    marginHorizontal: spacing.l,
    backgroundColor: colors.neutralBg,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.neutralStroke,
    overflow: 'hidden',
    ...shadow.card,
  },
  featureRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.m, padding: spacing.m },
  personaRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.m, padding: spacing.m },
  rowDivider: { borderBottomWidth: 1, borderBottomColor: colors.neutralStroke },
  rowIcon: {
    width: 38,
    height: 38,
    borderRadius: radius.l,
    alignItems: 'center',
    justifyContent: 'center',
  },
  langFlag: { fontSize: 20 },
  rowTitle: { ...typography.bodyStrong, color: colors.neutralFg },
  rowDesc: { ...typography.caption, color: colors.neutralFg2, marginTop: 1, lineHeight: 16 },
  phoneInput: { flex: 1, ...typography.body, color: colors.neutralFg, paddingVertical: spacing.s },
});
