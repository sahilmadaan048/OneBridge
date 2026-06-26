import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
} from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, spacing, typography, shadow } from '../src/theme/tokens';
import { Avatar } from '../src/components/Avatar';
import { Button } from '../src/components/Button';
import { ConsentBanner } from '../src/components/ConsentBanner';
import { LanguageSheet } from '../src/components/LanguageSheet';
import { callDraft } from '../src/store/callDraft';
import { useSettings } from '../src/store/settings';
import { getLanguage } from '../src/data/languages';
import { getPersona } from '../src/data/personas';
import { Participant } from '../src/types';
import { beginBridgeCall } from '../src/utils/startCall';

export default function RoomScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { myLanguage, myPhone, personaId, features } = useSettings();

  const [participants, setParticipants] = useState<Participant[]>([]);
  const [langTarget, setLangTarget] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  // Re-sync from the draft store whenever the screen regains focus
  // (e.g. after adding another contact).
  useFocusEffect(
    useCallback(() => {
      setParticipants(callDraft.get());
    }, [])
  );

  const removeParticipant = (id: string) => {
    callDraft.remove(id);
    setParticipants(callDraft.get());
  };

  const changeLang = (id: string, lang: string) => {
    callDraft.updateLang(id, lang);
    setParticipants(callDraft.get());
  };

  const start = async () => {
    if (participants.length === 0 || starting) return;
    setStarting(true);
    // Backend bridges two legs (A/B); the host is Speaker A and the first
    // participant is Speaker B. (callDraft keeps the full list for the UI.)
    const callId = await beginBridgeCall({
      myPhone,
      myLanguage,
      speakerB: participants[0],
      features,
      personaId,
    });
    setStarting(false);
    if (!callId) return;
    router.replace(`/call/${callId}`);
  };

  const targetParticipant = participants.find((p) => p.id === langTarget);
  const persona = getPersona(personaId);

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top + spacing.s }]}>
        <Pressable onPress={() => router.back()} hitSlop={8} style={styles.iconBtn}>
          <Ionicons name="chevron-back" size={22} color={colors.neutralFg} />
        </Pressable>
        <Text style={styles.headerTitle}>Bridge room</Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView
        contentContainerStyle={{ padding: spacing.l, paddingBottom: spacing.huge }}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.lead}>
          Everyone joins one call. OneBridge translates each person live into
          every other participant&apos;s language.
        </Text>

        {/* Host (you) */}
        <Text style={styles.sectionLabel}>HOST</Text>
        <View style={styles.hostCard}>
          <Avatar name="You" color={colors.brandPrimary} size={44} />
          <View style={{ flex: 1 }}>
            <Text style={styles.rowName}>You</Text>
            <Text style={styles.rowMeta}>
              {getLanguage(myLanguage).flag} {getLanguage(myLanguage).label} · {persona.name}
            </Text>
          </View>
          <Pressable onPress={() => router.push('/profile')} hitSlop={8}>
            <Ionicons name="settings-outline" size={20} color={colors.neutralFg3} />
          </Pressable>
        </View>

        {/* Participants */}
        <Text style={styles.sectionLabel}>
          PARTICIPANTS{participants.length ? ` · ${participants.length}` : ''}
        </Text>

        {participants.length === 0 ? (
          <View style={styles.emptyCard}>
            <Ionicons name="person-add-outline" size={26} color={colors.neutralStroke2} />
            <Text style={styles.emptyText}>No one added yet. Add a contact to begin.</Text>
          </View>
        ) : (
          participants.map((p) => (
            <View key={p.id} style={styles.partCard}>
              <Avatar name={p.name} color={colors.msGreen} size={44} />
              <View style={{ flex: 1 }}>
                <Text style={styles.rowName} numberOfLines={1}>
                  {p.name}
                </Text>
                <Text style={styles.rowMeta} numberOfLines={1}>
                  {p.phone}
                </Text>
                <View style={styles.partTags}>
                  <Pressable style={styles.langTag} onPress={() => setLangTarget(p.id)}>
                    <Text style={styles.langTagText}>
                      {getLanguage(p.lang).flag} {getLanguage(p.lang).label}
                    </Text>
                    <Ionicons name="chevron-down" size={13} color={colors.brandPrimaryDarker} />
                  </Pressable>
                  {!p.hasApp ? (
                    <View style={styles.noAppTag}>
                      <Ionicons name="call-outline" size={12} color={colors.neutralFg2} />
                      <Text style={styles.noAppText}>No app · hears translation</Text>
                    </View>
                  ) : null}
                </View>
              </View>
              <Pressable onPress={() => removeParticipant(p.id)} hitSlop={8}>
                <Ionicons name="close-circle" size={22} color={colors.neutralStroke2} />
              </Pressable>
            </View>
          ))
        )}

        <Pressable style={styles.addRow} onPress={() => router.push('/contacts')}>
          <View style={styles.addIcon}>
            <Ionicons name="add" size={20} color={colors.brandPrimary} />
          </View>
          <Text style={styles.addText}>Add another contact</Text>
        </Pressable>

        <View style={{ marginTop: spacing.l }}>
          <ConsentBanner />
        </View>
      </ScrollView>

      {/* Footer */}
      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.m }]}>
        <Button
          label={
            participants.length > 1
              ? `Start bridge call · ${participants.length} people`
              : 'Start bridge call'
          }
          onPress={start}
          disabled={participants.length === 0}
          fullWidth
          icon={<Ionicons name="call" size={18} color={colors.white} />}
        />
      </View>

      <LanguageSheet
        visible={!!langTarget}
        selected={targetParticipant?.lang ?? 'EN'}
        title={targetParticipant ? `${targetParticipant.name.split(' ')[0]} speaks` : 'Choose language'}
        onSelect={(code) => langTarget && changeLang(langTarget, code)}
        onClose={() => setLangTarget(null)}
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
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.neutralBgHover,
  },
  headerTitle: { ...typography.subtitle, color: colors.neutralFg },
  lead: { ...typography.body, color: colors.neutralFg2, lineHeight: 20, marginBottom: spacing.l },
  sectionLabel: {
    ...typography.captionStrong,
    color: colors.neutralFg3,
    letterSpacing: 0.6,
    marginTop: spacing.m,
    marginBottom: spacing.s,
  },
  hostCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.m,
    backgroundColor: colors.neutralBg,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.neutralStroke,
    padding: spacing.m,
    ...shadow.card,
  },
  partCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.m,
    backgroundColor: colors.neutralBg,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.neutralStroke,
    padding: spacing.m,
    marginBottom: spacing.s,
    ...shadow.card,
  },
  rowName: { ...typography.bodyStrong, color: colors.neutralFg },
  rowMeta: { ...typography.caption, color: colors.neutralFg2 },
  partTags: { flexDirection: 'row', alignItems: 'center', gap: spacing.s, marginTop: spacing.xs, flexWrap: 'wrap' },
  langTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.brandPrimaryTint,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.s,
    paddingVertical: 3,
  },
  langTagText: { ...typography.captionStrong, color: colors.brandPrimaryDarker },
  noAppTag: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  noAppText: { ...typography.caption, color: colors.neutralFg2 },
  emptyCard: {
    alignItems: 'center',
    gap: spacing.s,
    backgroundColor: colors.neutralBg,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.neutralStroke2,
    padding: spacing.xl,
  },
  emptyText: { ...typography.body, color: colors.neutralFg2, textAlign: 'center' },
  addRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.m,
    paddingVertical: spacing.m,
    marginTop: spacing.s,
  },
  addIcon: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.brandPrimary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addText: { ...typography.bodyStrong, color: colors.brandPrimary },
  footer: {
    paddingHorizontal: spacing.l,
    paddingTop: spacing.m,
    backgroundColor: colors.neutralBg,
    borderTopWidth: 1,
    borderTopColor: colors.neutralStroke,
  },
});
