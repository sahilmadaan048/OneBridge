import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  Pressable,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, spacing, typography, shadow } from '../src/theme/tokens';
import { Button } from '../src/components/Button';
import { ConsentBanner } from '../src/components/ConsentBanner';
import { LangCode, Participant } from '../src/types';
import { handleMakeCall } from '../src/services/setuCall';
import { showToast } from '../src/utils/toast';
import { callDraft } from '../src/store/callDraft';
import { useSettings } from '../src/store/settings';

interface SpeakerForm {
  name: string;
  phone: string;
  lang: LangCode;
}

const LANGS: { code: LangCode; label: string }[] = [
  { code: 'HI', label: 'Hindi' },
  { code: 'EN', label: 'English' },
];

export default function NewCallScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { myPhone } = useSettings();

  const [speakerA, setSpeakerA] = useState<SpeakerForm>({ name: '', phone: myPhone, lang: 'HI' });
  const [speakerB, setSpeakerB] = useState<SpeakerForm>({ name: '', phone: '917207658298', lang: 'EN' });
  const [starting, setStarting] = useState(false);

  const canStart = speakerA.phone.trim().length >= 6 && speakerB.phone.trim().length >= 6;

  const startCall = async () => {
    if (!canStart || starting) return;
    setStarting(true);

    const bParticipant: Participant = {
      id: 'b-' + Date.now(),
      name: speakerB.name || speakerB.phone,
      phone: speakerB.phone,
      lang: speakerB.lang,
      hasApp: false,
    };
    // Speaker A's form number is the originating leg, Speaker B is the callee.
    callDraft.set([bParticipant]);

    try {
      await handleMakeCall(speakerA.phone, speakerB.phone);
      showToast(
        'Calling both phones now — please answer both to start the AI conversation.'
      );
      const callId = 'BR' + Math.random().toString(36).slice(2, 10).toUpperCase();
      router.replace(`/call/${callId}`);
    } catch (e) {
      showToast(
        e instanceof Error && e.message.trim()
          ? e.message.trim()
          : 'Could not start the call. Please try again.'
      );
    } finally {
      setStarting(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top + spacing.s }]}>
        <Pressable onPress={() => router.back()} hitSlop={8} style={styles.closeBtn}>
          <Ionicons name="close" size={22} color={colors.neutralFg} />
        </Pressable>
        <Text style={styles.headerTitle}>New bridge call</Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.lead}>
          OneBridge will call both parties and bridge them with live translation.
        </Text>

        <SpeakerCard
          tag="A"
          accent={colors.brandPrimary}
          form={speakerA}
          onChange={setSpeakerA}
        />

        <View style={styles.bridgeConnector}>
          <View style={styles.connectorLine} />
          <View style={styles.connectorBadge}>
            <Ionicons name="swap-vertical" size={16} color={colors.brandPrimary} />
          </View>
          <View style={styles.connectorLine} />
        </View>

        <SpeakerCard
          tag="B"
          accent={colors.msGreen}
          form={speakerB}
          onChange={setSpeakerB}
        />

        <View style={{ marginTop: spacing.l }}>
          <ConsentBanner />
        </View>
      </ScrollView>

      {/* Footer CTA */}
      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.m }]}>
        <Button
          label={starting ? 'Calling…' : 'Start bridge call'}
          onPress={startCall}
          disabled={!canStart || starting}
          fullWidth
          icon={<Ionicons name="call" size={18} color={colors.white} />}
        />
      </View>
    </KeyboardAvoidingView>
  );
}

function SpeakerCard({
  tag,
  accent,
  form,
  onChange,
}: {
  tag: 'A' | 'B';
  accent: string;
  form: SpeakerForm;
  onChange: (f: SpeakerForm) => void;
}) {
  return (
    <View style={[styles.card, { borderTopColor: accent, borderTopWidth: 3 }]}>
      <View style={styles.cardHeader}>
        <View style={[styles.speakerTag, { backgroundColor: accent }]}>
          <Text style={styles.speakerTagText}>{tag}</Text>
        </View>
        <Text style={styles.cardTitle}>Speaker {tag}</Text>
      </View>

      <Field
        label="Name (optional)"
        icon="person-outline"
        placeholder="e.g. Priya Sharma"
        value={form.name}
        onChangeText={(name) => onChange({ ...form, name })}
      />

      <Field
        label="Phone number"
        icon="call-outline"
        placeholder="+91 98765 43210"
        keyboardType="phone-pad"
        value={form.phone}
        onChangeText={(phone) => onChange({ ...form, phone })}
      />

      <Text style={styles.fieldLabel}>Spoken language</Text>
      <View style={styles.langRow}>
        {LANGS.map((l) => {
          const active = form.lang === l.code;
          return (
            <Pressable
              key={l.code}
              onPress={() => onChange({ ...form, lang: l.code })}
              style={[
                styles.langChip,
                active && { backgroundColor: accent, borderColor: accent },
              ]}
            >
              <Text style={[styles.langText, active && { color: colors.white }]}>
                {l.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function Field({
  label,
  icon,
  ...inputProps
}: {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
} & React.ComponentProps<typeof TextInput>) {
  return (
    <View style={styles.fieldWrap}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View style={styles.inputRow}>
        <Ionicons name={icon} size={18} color={colors.neutralFg3} />
        <TextInput
          style={styles.input}
          placeholderTextColor={colors.neutralFg3}
          {...inputProps}
        />
      </View>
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
    backgroundColor: colors.neutralBgHover,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { ...typography.subtitle, color: colors.neutralFg },
  scroll: { padding: spacing.l },
  lead: { ...typography.body, color: colors.neutralFg2, marginBottom: spacing.l },
  card: {
    backgroundColor: colors.neutralBg,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.neutralStroke,
    padding: spacing.l,
    ...shadow.card,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.m, marginBottom: spacing.l },
  speakerTag: {
    width: 32,
    height: 32,
    borderRadius: radius.m,
    alignItems: 'center',
    justifyContent: 'center',
  },
  speakerTagText: { ...typography.bodyStrong, color: colors.white },
  cardTitle: { ...typography.subtitle, color: colors.neutralFg },
  fieldWrap: { marginBottom: spacing.m },
  fieldLabel: { ...typography.captionStrong, color: colors.neutralFg2, marginBottom: spacing.xs },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.s,
    backgroundColor: colors.neutralBgAlt,
    borderWidth: 1,
    borderColor: colors.neutralStroke2,
    borderRadius: radius.l,
    paddingHorizontal: spacing.m,
    height: 48,
  },
  input: { flex: 1, ...typography.body, color: colors.neutralFg },
  langRow: { flexDirection: 'row', gap: spacing.s },
  langChip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: spacing.m,
    borderRadius: radius.l,
    borderWidth: 1,
    borderColor: colors.neutralStroke2,
    backgroundColor: colors.neutralBgAlt,
  },
  langText: { ...typography.bodyStrong, color: colors.neutralFg2 },
  bridgeConnector: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.m },
  connectorLine: { flex: 1, height: 1, backgroundColor: colors.neutralStroke2 },
  connectorBadge: {
    width: 32,
    height: 32,
    borderRadius: radius.pill,
    backgroundColor: colors.brandPrimaryTint,
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: spacing.s,
  },
  footer: {
    paddingHorizontal: spacing.l,
    paddingTop: spacing.m,
    backgroundColor: colors.neutralBg,
    borderTopWidth: 1,
    borderTopColor: colors.neutralStroke,
  },
});
