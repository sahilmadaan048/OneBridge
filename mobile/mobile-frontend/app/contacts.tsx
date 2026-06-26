import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  Pressable,
  SectionList,
  Modal,
  ActivityIndicator,
  Linking,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, spacing, typography, shadow } from '../src/theme/tokens';
import { Avatar } from '../src/components/Avatar';
import { Button } from '../src/components/Button';
import { LanguageSheet } from '../src/components/LanguageSheet';
import { useDeviceContacts } from '../src/data/useDeviceContacts';
import { getLanguage } from '../src/data/languages';
import { callDraft } from '../src/store/callDraft';
import { Contact, Participant } from '../src/types';
import { useSettings } from '../src/store/settings';
import { beginBridgeCall } from '../src/utils/startCall';

/** Best-effort default language from the phone country code. */
function inferLang(phone: string): string {
  const map: { prefix: string; lang: string }[] = [
    { prefix: '+91', lang: 'HI' },
    { prefix: '+1', lang: 'EN' },
    { prefix: '+44', lang: 'EN' },
    { prefix: '+39', lang: 'IT' },
    { prefix: '+34', lang: 'ES' },
    { prefix: '+86', lang: 'ZH' },
    { prefix: '+971', lang: 'AR' },
    { prefix: '+49', lang: 'DE' },
    { prefix: '+81', lang: 'JA' },
    { prefix: '+55', lang: 'PT' },
    { prefix: '+7', lang: 'RU' },
  ];
  const hit = map.find((m) => phone.replace(/\s/g, '').startsWith(m.prefix));
  return hit?.lang ?? 'EN';
}

const AVATAR_COLORS = [
  colors.brandPrimary,
  colors.msGreen,
  colors.msRed,
  colors.msBlue,
  colors.brandPrimaryDark,
];

export default function ContactsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { myPhone, myLanguage, features, personaId } = useSettings();
  const { contacts, status, usingDemo } = useDeviceContacts();

  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Contact | null>(null);
  const [lang, setLang] = useState('EN');
  const [langSheet, setLangSheet] = useState(false);
  const [starting, setStarting] = useState(false);

  const sections = useMemo(() => {
    const filtered = contacts.filter(
      (c) =>
        c.name.toLowerCase().includes(query.toLowerCase()) ||
        c.phone.replace(/\s/g, '').includes(query.replace(/\s/g, ''))
    ).sort((a, b) => a.name.localeCompare(b.name));

    const groups: Record<string, Contact[]> = {};
    filtered.forEach((c) => {
      const letter = (c.name[0] || '#').toUpperCase();
      (groups[letter] ||= []).push(c);
    });
    return Object.keys(groups)
      .sort()
      .map((letter) => ({ title: letter, data: groups[letter] }));
  }, [query, contacts]);

  const openContact = (c: Contact) => {
    setSelected(c);
    setLang(inferLang(c.phone));
  };

  const toParticipant = (c: Contact): Participant => ({
    id: c.id,
    name: c.name,
    phone: c.phone,
    lang,
    hasApp: c.hasApp,
  });

  const callNow = async () => {
    if (!selected || starting) return;
    setStarting(true);
    const speakerB = toParticipant(selected);
    callDraft.set([speakerB]);
    const callId = await beginBridgeCall({
      myPhone,
      myLanguage,
      speakerB,
      features,
      personaId,
    });
    setStarting(false);
    if (!callId) return;
    setSelected(null);
    router.replace(`/call/${callId}`);
  };

  const addToRoom = () => {
    if (!selected) return;
    callDraft.add(toParticipant(selected));
    setSelected(null);
    router.push('/room');
  };

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top + spacing.s }]}>
        <Pressable onPress={() => router.back()} hitSlop={8} style={styles.closeBtn}>
          <Ionicons name="close" size={22} color={colors.neutralFg} />
        </Pressable>
        <Text style={styles.headerTitle}>Choose a contact</Text>
        <View style={{ width: 36 }} />
      </View>

      {/* Search */}
      <View style={styles.searchWrap}>
        <View style={styles.searchBox}>
          <Ionicons name="search" size={18} color={colors.neutralFg3} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search name or number"
            placeholderTextColor={colors.neutralFg3}
            value={query}
            onChangeText={setQuery}
          />
          {query.length > 0 ? (
            <Pressable onPress={() => setQuery('')} hitSlop={8}>
              <Ionicons name="close-circle" size={18} color={colors.neutralFg3} />
            </Pressable>
          ) : null}
        </View>
      </View>

      {status === 'denied' ? (
        <Pressable style={styles.banner} onPress={() => Linking.openSettings()}>
          <Ionicons name="lock-closed" size={16} color={colors.brandPrimary} />
          <Text style={styles.bannerText}>
            Contacts access is off, so you&apos;re seeing demo contacts. Tap to enable it
            in Settings.
          </Text>
          <Ionicons name="chevron-forward" size={16} color={colors.neutralFg3} />
        </Pressable>
      ) : usingDemo && status !== 'loading' ? (
        <View style={styles.banner}>
          <Ionicons name="information-circle" size={16} color={colors.brandPrimary} />
          <Text style={styles.bannerText}>
            Showing demo contacts on this device.
          </Text>
        </View>
      ) : null}

      {status === 'loading' ? (
        <View style={styles.loading}>
          <ActivityIndicator color={colors.brandPrimary} />
          <Text style={styles.loadingText}>Loading your contacts…</Text>
        </View>
      ) : (
      <SectionList
        sections={sections}
        keyExtractor={(c) => c.id}
        contentContainerStyle={{ paddingBottom: insets.bottom + spacing.huge }}
        stickySectionHeadersEnabled={false}
        showsVerticalScrollIndicator={false}
        renderSectionHeader={({ section }) => (
          <Text style={styles.sectionHeader}>{section.title}</Text>
        )}
        renderItem={({ item, index }) => (
          <Pressable style={styles.row} onPress={() => openContact(item)}>
            <Avatar
              name={item.name}
              color={AVATAR_COLORS[index % AVATAR_COLORS.length]}
              size={44}
            />
            <View style={styles.rowText}>
              <Text style={styles.rowName}>{item.name}</Text>
              <Text style={styles.rowPhone}>{item.phone}</Text>
            </View>
            {item.hasApp ? (
              <View style={styles.appBadge}>
                <Ionicons name="checkmark-circle" size={14} color={colors.msGreen} />
                <Text style={styles.appBadgeText}>On OneBridge</Text>
              </View>
            ) : (
              <Ionicons name="chevron-forward" size={18} color={colors.neutralFg3} />
            )}
          </Pressable>
        )}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Ionicons name="person-outline" size={28} color={colors.neutralStroke2} />
            <Text style={styles.emptyText}>
              {query ? `No contacts match “${query}”.` : 'No contacts found on this device.'}
            </Text>
          </View>
        }
      />
      )}
      {/* Contact action sheet */}
      <Modal
        visible={!!selected}
        transparent
        animationType="slide"
        onRequestClose={() => setSelected(null)}
      >
        <Pressable style={styles.backdrop} onPress={() => setSelected(null)} />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + spacing.l }]}>
          <View style={styles.grabber} />
          {selected ? (
            <>
              <View style={styles.sheetHead}>
                <Avatar name={selected.name} size={48} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.sheetName}>{selected.name}</Text>
                  <Text style={styles.sheetPhone}>{selected.phone}</Text>
                </View>
              </View>

              {!selected.hasApp ? (
                <View style={styles.noticeRow}>
                  <Ionicons name="information-circle" size={16} color={colors.brandPrimary} />
                  <Text style={styles.noticeText}>
                    {selected.name.split(' ')[0]} doesn&apos;t have OneBridge — they&apos;ll
                    still hear the call translated into their language.
                  </Text>
                </View>
              ) : null}

              {/* Language selector */}
              <Pressable style={styles.langPick} onPress={() => setLangSheet(true)}>
                <Text style={styles.langPickLabel}>They speak</Text>
                <View style={styles.langPickValue}>
                  <Text style={styles.langFlag}>{getLanguage(lang).flag}</Text>
                  <Text style={styles.langName}>{getLanguage(lang).label}</Text>
                  <Ionicons name="chevron-down" size={16} color={colors.neutralFg2} />
                </View>
              </Pressable>

              {/* Call / Add to room */}
              <View style={styles.actions}>
                <Button
                  label={starting ? 'Calling…' : 'Call'}
                  variant="secondary"
                  onPress={callNow}
                  disabled={starting}
                  icon={<Ionicons name="call" size={18} color={colors.brandPrimary} />}
                  style={styles.actionBtn}
                />
                <Button
                  label="Add to room"
                  onPress={addToRoom}
                  icon={<Ionicons name="people" size={18} color={colors.white} />}
                  style={styles.actionBtn}
                />
              </View>
            </>
          ) : null}
        </View>
      </Modal>

      <LanguageSheet
        visible={langSheet}
        selected={lang}
        title="They speak"
        onSelect={setLang}
        onClose={() => setLangSheet(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.neutralBgAlt },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.l,
    paddingBottom: spacing.m,
    backgroundColor: colors.neutralBg,
    borderBottomWidth: 1,
    borderBottomColor: colors.neutralStroke,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.neutralBgHover,
  },
  headerTitle: { ...typography.subtitle, color: colors.neutralFg },
  searchWrap: { paddingHorizontal: spacing.l, paddingVertical: spacing.m, backgroundColor: colors.neutralBg },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.s,
    backgroundColor: colors.neutralBgHover,
    borderRadius: radius.l,
    paddingHorizontal: spacing.m,
    height: 44,
  },
  searchInput: { flex: 1, ...typography.body, color: colors.neutralFg, padding: 0 },
  sectionHeader: {
    ...typography.captionStrong,
    color: colors.neutralFg3,
    paddingHorizontal: spacing.l,
    paddingTop: spacing.l,
    paddingBottom: spacing.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.m,
    paddingHorizontal: spacing.l,
    paddingVertical: spacing.s,
  },
  rowText: { flex: 1 },
  rowName: { ...typography.bodyStrong, color: colors.neutralFg },
  rowPhone: { ...typography.caption, color: colors.neutralFg2 },
  appBadge: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  appBadgeText: { ...typography.caption, color: colors.msGreen, fontWeight: '600' },
  empty: { alignItems: 'center', padding: spacing.xxl, gap: spacing.s },
  emptyText: { ...typography.body, color: colors.neutralFg2 },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.s,
    marginHorizontal: spacing.l,
    marginBottom: spacing.s,
    backgroundColor: colors.brandPrimaryTint,
    borderRadius: radius.l,
    paddingHorizontal: spacing.m,
    paddingVertical: spacing.s,
  },
  bannerText: { ...typography.caption, color: colors.brandPrimaryDarker, flex: 1, lineHeight: 18 },
  loading: { alignItems: 'center', justifyContent: 'center', paddingVertical: spacing.huge, gap: spacing.m },
  loadingText: { ...typography.body, color: colors.neutralFg2 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)' },
  sheet: {
    backgroundColor: colors.neutralBg,
    borderTopLeftRadius: radius.xxl,
    borderTopRightRadius: radius.xxl,
    paddingHorizontal: spacing.l,
    paddingTop: spacing.s,
  },
  grabber: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.neutralStroke2,
    marginBottom: spacing.l,
  },
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.m, marginBottom: spacing.l },
  sheetName: { ...typography.subtitle, color: colors.neutralFg },
  sheetPhone: { ...typography.body, color: colors.neutralFg2 },
  noticeRow: {
    flexDirection: 'row',
    gap: spacing.s,
    backgroundColor: colors.brandPrimaryTint,
    borderRadius: radius.l,
    padding: spacing.m,
    marginBottom: spacing.l,
  },
  noticeText: { ...typography.caption, color: colors.brandPrimaryDarker, flex: 1, lineHeight: 18 },
  langPick: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.neutralBgHover,
    borderRadius: radius.l,
    paddingHorizontal: spacing.m,
    paddingVertical: spacing.m,
    marginBottom: spacing.l,
  },
  langPickLabel: { ...typography.body, color: colors.neutralFg2 },
  langPickValue: { flexDirection: 'row', alignItems: 'center', gap: spacing.s },
  langFlag: { fontSize: 18 },
  langName: { ...typography.bodyStrong, color: colors.neutralFg },
  actions: { flexDirection: 'row', gap: spacing.m },
  actionBtn: { flex: 1 },
});
