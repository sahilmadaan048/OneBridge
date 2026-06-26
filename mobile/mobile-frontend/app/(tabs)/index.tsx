import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  FlatList,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, spacing, typography, shadow } from '../../src/theme/tokens';
import { BrandLogo } from '../../src/components/BrandLogo';
import { Button } from '../../src/components/Button';
import { CallListItem } from '../../src/components/CallListItem';
import { recentCalls } from '../../src/mockData';
import { useSettings } from '../../src/store/settings';

const FEATURES = [
  {
    icon: 'language' as const,
    title: 'Multilingual',
    desc: 'Many languages, in real time',
    color: colors.brandPrimary,
    bg: colors.brandPrimaryTint,
  },
  {
    icon: 'shield-half' as const,
    title: 'Sentiment Shield',
    desc: 'Warns on pressure & abuse',
    color: colors.msRed,
    bg: colors.redTint,
  },
  {
    icon: 'sparkles' as const,
    title: 'Fact-Check',
    desc: 'Whispers price corrections',
    color: colors.msBlue,
    bg: colors.blueTint,
  },
  {
    icon: 'mic' as const,
    title: 'Hey OneBridge',
    desc: 'Ask the agent mid-call',
    color: colors.msGreen,
    bg: colors.greenTint,
  },
];

export default function HomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { contactsGranted, setContactsGranted } = useSettings();

  const startBridgeCall = () => {
    if (!contactsGranted) {
      setContactsGranted(true);
    }
    router.push('/contacts');
  };

  return (
    <View style={styles.container}>
      {/* Brand header */}
      <View style={[styles.header, { paddingTop: insets.top + spacing.s }]}>
        <View style={styles.headerRow}>
          <View style={styles.brandRow}>
            <BrandLogo size={30} />
            <View>
              <Text style={styles.brandName}>OneBridge</Text>
              <Text style={styles.brandTag}>Speak freely. Understand instantly.</Text>
            </View>
          </View>
          <Pressable style={styles.plusBtn} hitSlop={8} onPress={startBridgeCall}>
            <Ionicons name="add" size={24} color={colors.white} />
          </Pressable>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={{ paddingBottom: spacing.huge }}
        showsVerticalScrollIndicator={false}
      >
        {/* Contacts permission gate */}
        {!contactsGranted ? (
          <View style={styles.permWrap}>
            <View style={styles.permCard}>
              <View style={styles.permIcon}>
                <Ionicons name="people" size={22} color={colors.brandPrimary} />
              </View>
              <Text style={styles.permTitle}>Can OneBridge access your Contacts?</Text>
              <Text style={styles.permDesc}>
                We use your contacts so you can start a bridge call with anyone —
                even if they don&apos;t have the app. Numbers stay on your device.
              </Text>
              <View style={styles.permActions}>
                <Button
                  label="Don't allow"
                  variant="secondary"
                  onPress={() => setContactsGranted(false)}
                  style={styles.permBtn}
                />
                <Button
                  label="Allow"
                  onPress={() => setContactsGranted(true)}
                  style={styles.permBtn}
                />
              </View>
            </View>
          </View>
        ) : null}

        {/* Hero card */}
        <View style={styles.heroWrap}>
          <View style={styles.hero}>
            <View style={styles.heroGlow} />
            <Text style={styles.heroEyebrow}>BRIDGE A NEW CALL</Text>
            <Text style={styles.heroTitle}>
              Talk across languages,{'\n'}with trust built in.
            </Text>
            <Text style={styles.heroSub}>
              Pick anyone from your contacts. OneBridge dials them, translates
              live for every participant, and records a verifiable agreement.
            </Text>
            <Button
              label="Start a bridge call"
              variant="secondary"
              onPress={startBridgeCall}
              icon={<Ionicons name="call" size={18} color={colors.brandPrimary} />}
              style={styles.heroBtn}
            />
          </View>
        </View>

        {/* Feature grid */}
        <Text style={styles.sectionTitle}>What OneBridge does</Text>
        <View style={styles.featureGrid}>
          {FEATURES.map((f) => (
            <View key={f.title} style={styles.featureCard}>
              <View style={[styles.featureIcon, { backgroundColor: f.bg }]}>
                <Ionicons name={f.icon} size={20} color={f.color} />
              </View>
              <Text style={styles.featureTitle}>{f.title}</Text>
              <Text style={styles.featureDesc}>{f.desc}</Text>
            </View>
          ))}
        </View>

        {/* Recent calls */}
        <View style={styles.recentHeader}>
          <Text style={styles.sectionTitle}>Recent calls</Text>
          <Pressable onPress={() => router.push('/history')}>
            <Text style={styles.seeAll}>See all</Text>
          </Pressable>
        </View>

        <View style={styles.recentCard}>
          <FlatList
            data={recentCalls}
            scrollEnabled={false}
            keyExtractor={(c) => c.id}
            ItemSeparatorComponent={() => <View style={styles.separator} />}
            renderItem={({ item }) => (
              <CallListItem call={item} onPress={() => router.push(`/call/${item.id}`)} />
            )}
          />
        </View>
      </ScrollView>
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
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.m },
  brandName: { ...typography.title, color: colors.neutralFg },
  brandTag: { ...typography.caption, color: colors.neutralFg2 },
  plusBtn: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    backgroundColor: colors.brandPrimary,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow.card,
  },
  permWrap: { paddingHorizontal: spacing.l, paddingTop: spacing.l },
  permCard: {
    backgroundColor: colors.neutralBg,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.neutralStroke,
    padding: spacing.l,
    ...shadow.card,
  },
  permIcon: {
    width: 44,
    height: 44,
    borderRadius: radius.l,
    backgroundColor: colors.brandPrimaryTint,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.m,
  },
  permTitle: { ...typography.subtitle, color: colors.neutralFg, marginBottom: spacing.xs },
  permDesc: { ...typography.body, color: colors.neutralFg2, lineHeight: 20, marginBottom: spacing.l },
  permActions: { flexDirection: 'row', gap: spacing.m },
  permBtn: { flex: 1 },
  heroWrap: { paddingHorizontal: spacing.l, paddingTop: spacing.l },
  hero: {
    backgroundColor: colors.brandPrimaryDarker,
    borderRadius: radius.xxl,
    padding: spacing.xl,
    overflow: 'hidden',
    ...shadow.raised,
  },
  heroGlow: {
    position: 'absolute',
    top: -60,
    right: -40,
    width: 180,
    height: 180,
    borderRadius: 90,
    backgroundColor: colors.brandPrimary,
    opacity: 0.5,
  },
  heroEyebrow: {
    ...typography.captionStrong,
    color: colors.brandPrimaryLight,
    letterSpacing: 1,
    marginBottom: spacing.s,
  },
  heroTitle: { ...typography.display, color: colors.white, marginBottom: spacing.s },
  heroSub: {
    ...typography.body,
    color: colors.brandPrimaryLight,
    marginBottom: spacing.l,
    lineHeight: 20,
  },
  heroBtn: { alignSelf: 'flex-start', paddingHorizontal: spacing.xxl },
  sectionTitle: {
    ...typography.subtitle,
    color: colors.neutralFg,
    paddingHorizontal: spacing.l,
    marginTop: spacing.xxl,
    marginBottom: spacing.m,
  },
  featureGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: spacing.l,
    gap: spacing.m,
  },
  featureCard: {
    width: '47.5%',
    flexGrow: 1,
    backgroundColor: colors.neutralBg,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.neutralStroke,
    padding: spacing.l,
    ...shadow.card,
  },
  featureIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.l,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.m,
  },
  featureTitle: { ...typography.bodyStrong, color: colors.neutralFg, marginBottom: 2 },
  featureDesc: { ...typography.caption, color: colors.neutralFg2 },
  recentHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingRight: spacing.l,
  },
  seeAll: { ...typography.bodyStrong, color: colors.brandPrimary, marginTop: spacing.xxl, marginBottom: spacing.m },
  recentCard: {
    marginHorizontal: spacing.l,
    backgroundColor: colors.neutralBg,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.neutralStroke,
    paddingVertical: spacing.xs,
    ...shadow.card,
  },
  separator: { height: 1, backgroundColor: colors.neutralStroke, marginHorizontal: spacing.l },
});
