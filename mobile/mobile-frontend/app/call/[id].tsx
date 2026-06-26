import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  Alert,
  Modal,
  TextInput,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, spacing, typography, shadow } from '../../src/theme/tokens';
import { Avatar } from '../../src/components/Avatar';
import { TranscriptBubble } from '../../src/components/TranscriptBubble';
import { SentimentBanner } from '../../src/components/SentimentBanner';
import { FactCheckCard } from '../../src/components/FactCheckCard';
import { LedgerCard } from '../../src/components/LedgerCard';
import { ConsentBanner } from '../../src/components/ConsentBanner';
import {
  sampleTranscript,
  sampleAlerts,
  sampleLedger,
  recentCalls,
} from '../../src/mockData';
import { formatDuration } from '../../src/utils/format';
import { useSettings } from '../../src/store/settings';
import { callDraft } from '../../src/store/callDraft';
import { getLanguage } from '../../src/data/languages';
import { useLiveCall } from '../../src/hooks/useLiveCall';
import { idleLedger } from '../../src/utils/startCall';
import { apiClient } from '../../src/api/apiClient';

type Tab = 'conversation' | 'insights';

interface HeyTurn {
  id: string;
  q: string;
  a: string;
}

const HEY_SUGGESTIONS = [
  "What is today's wheat market price?",
  'Summarize the deal so far',
  'Is ₹2,250 per quintal a fair price?',
  'What documents do we need for this trade?',
];

const PART_COLORS = [colors.msGreen, colors.msBlue, colors.msYellow, colors.msRed, colors.brandPrimaryDark];

function langTag(code: string): string {
  const l = getLanguage(code);
  return `${l.flag} ${l.code}`;
}

export default function CallScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const existing = recentCalls.find((c) => c.id === id);
  const isLive = !existing;
  const { features, myLanguage } = useSettings();
  const liveParticipants = useMemo(() => (isLive ? callDraft.get() : []), [isLive]);

  // Live feed: real backend dashboard WS (or offline mock feed) for any call
  // that isn't a finished history record.
  const live = useLiveCall(id, isLive);

  const [tab, setTab] = useState<Tab>('conversation');
  const [elapsed, setElapsed] = useState(0);
  const [muted, setMuted] = useState(false);
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [showIntro, setShowIntro] = useState(isLive);
  const [heyOpen, setHeyOpen] = useState(false);
  const [heyTurns, setHeyTurns] = useState<HeyTurn[]>([]);
  const [heyInput, setHeyInput] = useState('');
  const [heyThinking, setHeyThinking] = useState(false);
  const scrollRef = useRef<ScrollView>(null);

  const title = existing?.title ?? 'Live bridge call';
  const speakerAName = existing?.speakerA.name ?? 'Priya Sharma';
  const speakerBName = existing?.speakerB.name ?? 'David Chen';

  // History calls replay the recorded sample; live calls stream from the feed.
  const transcript = isLive ? live.transcript : sampleTranscript;
  const alerts = isLive ? live.alerts : sampleAlerts;
  const ledger = isLive ? live.ledger ?? idleLedger() : existing?.ledger ?? sampleLedger;

  // "Microsoft OneBridge connected" recording intro (auto-dismiss).
  useEffect(() => {
    if (!isLive) return;
    const t = setTimeout(() => setShowIntro(false), 2800);
    return () => clearTimeout(t);
  }, [isLive]);

  // Auto-scroll as new live transcript lines arrive.
  useEffect(() => {
    if (!isLive) return;
    scrollRef.current?.scrollToEnd({ animated: true });
  }, [isLive, transcript.length]);

  const askHey = (question: string) => {
    const q = question.trim();
    if (!q) return;
    setHeyInput('');
    setHeyThinking(true);
    const turnId = `hey-${Date.now()}`;
    apiClient.ask(id, q).then(({ answer }) => {
      setHeyTurns((t) => [...t, { id: turnId, q, a: answer }]);
      setHeyThinking(false);
    });
  };

  const openHey = () => {
    if (!features.heyOneBridge) {
      Alert.alert('Hey OneBridge', 'Enable “Hey OneBridge” in Profile to use the in-call agent.');
      return;
    }
    setHeyOpen(true);
  };

  // Call timer
  useEffect(() => {
    if (!isLive) return;
    const t = setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => clearInterval(t);
  }, [isLive]);

  const liveAlerts = alerts.filter((a) => !dismissed.has(a.id));

  const endCall = () => {
    Alert.alert('End call?', 'The agreement ledger will be saved to history.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'End', style: 'destructive', onPress: () => router.replace('/') },
    ]);
  };

  const downloadMom = () => {
    Alert.alert(
      'Download MoM',
      'PDF export connects to the backend endpoint (coming soon).'
    );
  };

  return (
    <View style={styles.container}>
      {/* App bar */}
      <View style={[styles.appBar, { paddingTop: insets.top + spacing.s }]}>
        <Pressable onPress={() => router.back()} hitSlop={8} style={styles.iconBtn}>
          <Ionicons name="chevron-down" size={22} color={colors.white} />
        </Pressable>
        <View style={styles.appBarCenter}>
          <Text style={styles.appBarTitle} numberOfLines={1}>
            {title}
          </Text>
          <View style={styles.statusRow}>
            {isLive ? (
              <>
                <View style={styles.liveDot} />
                <Text style={styles.statusText}>LIVE · {formatDuration(elapsed)}</Text>
              </>
            ) : (
              <Text style={styles.statusText}>
                Completed · {formatDuration(existing?.durationSec)}
              </Text>
            )}
          </View>
        </View>
        <View style={styles.iconBtn} />
      </View>

      {/* Participants */}
      {isLive && liveParticipants.length > 0 ? (
        <View style={styles.participantsMulti}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.participantsScroll}
          >
            <Participant name="You" lang={langTag(myLanguage)} color={colors.brandPrimary} />
            <View style={styles.bridgeIcon}>
              <Ionicons name="git-compare" size={18} color={colors.brandPrimaryLight} />
              <Text style={styles.bridgeLabel}>OneBridge</Text>
            </View>
            {liveParticipants.map((p, i) => (
              <Participant
                key={p.id}
                name={p.name}
                lang={langTag(p.lang)}
                color={PART_COLORS[i % PART_COLORS.length]}
              />
            ))}
          </ScrollView>
        </View>
      ) : (
        <View style={styles.participants}>
          <Participant name={speakerAName} lang="🇮🇳 HI" color={colors.brandPrimary} />
          <View style={styles.bridgeIcon}>
            <Ionicons name="git-compare" size={18} color={colors.brandPrimaryLight} />
            <Text style={styles.bridgeLabel}>OneBridge</Text>
          </View>
          <Participant name={speakerBName} lang="🇬🇧 EN" color={colors.msGreen} align="right" />
        </View>
      )}

      {/* Segmented control */}
      <View style={styles.segment}>
        <SegmentBtn label="Conversation" active={tab === 'conversation'} onPress={() => setTab('conversation')} />
        <SegmentBtn
          label="Insights"
          active={tab === 'insights'}
          onPress={() => setTab('insights')}
          badge={liveAlerts.length}
        />
      </View>

      <ScrollView
        ref={scrollRef}
        style={styles.body}
        contentContainerStyle={styles.bodyContent}
        showsVerticalScrollIndicator={false}
      >
        {tab === 'conversation' ? (
          <>
            <ConsentBanner />
            <View style={{ height: spacing.l }} />
            {features.transcription ? (
              <>
                {transcript.map((line) => (
                  <TranscriptBubble key={line.id} line={line} />
                ))}
                {isLive ? (
                  <View style={styles.typingRow}>
                    <View style={styles.typingDot} />
                    <View style={[styles.typingDot, { opacity: 0.6 }]} />
                    <View style={[styles.typingDot, { opacity: 0.3 }]} />
                    <Text style={styles.typingText}>
                      {live.feedStatus === 'mock'
                        ? 'listening & translating…'
                        : live.feedStatus === 'open'
                        ? 'connected · listening & translating…'
                        : `feed ${live.feedStatus}…`}
                    </Text>
                  </View>
                ) : null}
              </>
            ) : (
              <View style={styles.emptyInsights}>
                <Ionicons name="text" size={30} color={colors.neutralStroke2} />
                <Text style={styles.emptyText}>
                  Transcription is off. Everyone still hears live translated audio —
                  enable captions in Profile to read the conversation here.
                </Text>
              </View>
            )}
          </>
        ) : (
          <View style={{ gap: spacing.l }}>
            {liveAlerts.length === 0 ? (
              <View style={styles.emptyInsights}>
                <Ionicons name="shield-checkmark" size={32} color={colors.neutralStroke2} />
                <Text style={styles.emptyText}>
                  No alerts yet. OneBridge is monitoring tone and claims in real time.
                </Text>
              </View>
            ) : (
              liveAlerts.map((a) =>
                a.kind === 'sentiment' ? (
                  <SentimentBanner
                    key={a.id}
                    alert={a}
                    onDismiss={() => setDismissed((d) => new Set(d).add(a.id))}
                  />
                ) : features.oneBridgeSuggestion ? (
                  <FactCheckCard key={a.id} alert={a} />
                ) : null
              )
            )}
            {features.meetingTranscript ? (
              <LedgerCard ledger={ledger} onDownload={downloadMom} />
            ) : null}
          </View>
        )}
      </ScrollView>

      {/* Call controls */}
      <View style={[styles.controls, { paddingBottom: insets.bottom + spacing.m }]}>
        <ControlButton
          icon={muted ? 'mic-off' : 'mic'}
          label={muted ? 'Unmute' : 'Mute'}
          active={muted}
          onPress={() => setMuted((m) => !m)}
        />
        {/* "Hey OneBridge" in-call agent */}
        <Pressable style={styles.wakeBtn} onPress={openHey}>
          <Ionicons name="sparkles" size={22} color={colors.white} />
          <Text style={styles.wakeText}>Hey OneBridge</Text>
        </Pressable>
        <ControlButton icon="call" label="End" danger onPress={endCall} />
      </View>

      {/* Recording / connected intro overlay */}
      {showIntro ? (
        <View style={[styles.introWrap, { top: insets.top + 64 }]} pointerEvents="none">
          <View style={styles.introCard}>
            <View style={styles.recDot} />
            <Text style={styles.introText}>
              Microsoft OneBridge connected — this call is now being recorded.
            </Text>
          </View>
        </View>
      ) : null}

      {/* Hey OneBridge agent panel */}
      <Modal
        visible={heyOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setHeyOpen(false)}
      >
        <Pressable style={styles.heyBackdrop} onPress={() => setHeyOpen(false)} />
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.heySheetWrap}
        >
          <View style={[styles.heySheet, { paddingBottom: insets.bottom + spacing.m }]}>
            <View style={styles.grabber} />
            <View style={styles.heyHead}>
              <View style={styles.heyBadge}>
                <Ionicons name="sparkles" size={16} color={colors.white} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.heyTitle}>Hey OneBridge</Text>
                <Text style={styles.heySub}>Ask anything — the others won&apos;t hear it.</Text>
              </View>
              <Pressable onPress={() => setHeyOpen(false)} hitSlop={8}>
                <Ionicons name="close" size={22} color={colors.neutralFg2} />
              </Pressable>
            </View>

            <ScrollView
              style={styles.heyBody}
              contentContainerStyle={{ paddingVertical: spacing.s, gap: spacing.m }}
              showsVerticalScrollIndicator={false}
            >
              {heyTurns.length === 0 && !heyThinking ? (
                <Text style={styles.heyHint}>
                  Try a question or pick a suggestion below.
                </Text>
              ) : null}
              {heyTurns.map((t) => (
                <View key={t.id} style={{ gap: spacing.xs }}>
                  <View style={styles.heyQ}>
                    <Text style={styles.heyQText}>{t.q}</Text>
                  </View>
                  <View style={styles.heyA}>
                    <Ionicons name="sparkles" size={14} color={colors.brandPrimary} />
                    <Text style={styles.heyAText}>{t.a}</Text>
                  </View>
                </View>
              ))}
              {heyThinking ? (
                <View style={styles.heyA}>
                  <Ionicons name="sparkles" size={14} color={colors.brandPrimary} />
                  <Text style={styles.heyAText}>Thinking…</Text>
                </View>
              ) : null}
            </ScrollView>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.heyChips}
            >
              {HEY_SUGGESTIONS.map((s) => (
                <Pressable key={s} style={styles.heyChip} onPress={() => askHey(s)}>
                  <Text style={styles.heyChipText}>{s}</Text>
                </Pressable>
              ))}
            </ScrollView>

            <View style={styles.heyInputRow}>
              <TextInput
                style={styles.heyInput}
                placeholder="Ask OneBridge…"
                placeholderTextColor={colors.neutralFg3}
                value={heyInput}
                onChangeText={setHeyInput}
                onSubmitEditing={() => askHey(heyInput)}
                returnKeyType="send"
              />
              <Pressable
                style={[styles.heySend, !heyInput.trim() && { opacity: 0.4 }]}
                onPress={() => askHey(heyInput)}
                disabled={!heyInput.trim()}
              >
                <Ionicons name="arrow-up" size={20} color={colors.white} />
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

function Participant({
  name,
  lang,
  color,
  align,
}: {
  name: string;
  lang: string;
  color: string;
  align?: 'right';
}) {
  return (
    <View style={[styles.participant, align === 'right' && { alignItems: 'flex-end' }]}>
      <Avatar name={name} color={color} size={40} />
      <Text style={styles.participantName} numberOfLines={1}>
        {name.split(' ')[0]}
      </Text>
      <Text style={styles.participantLang}>{lang}</Text>
    </View>
  );
}

function SegmentBtn({
  label,
  active,
  onPress,
  badge,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  badge?: number;
}) {
  return (
    <Pressable onPress={onPress} style={[styles.segmentBtn, active && styles.segmentBtnActive]}>
      <Text style={[styles.segmentText, active && styles.segmentTextActive]}>{label}</Text>
      {badge ? (
        <View style={styles.segmentBadge}>
          <Text style={styles.segmentBadgeText}>{badge}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

function ControlButton({
  icon,
  label,
  onPress,
  active,
  danger,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  active?: boolean;
  danger?: boolean;
}) {
  const bg = danger ? colors.msRed : active ? colors.brandPrimary : colors.neutralBgHover;
  const fg = danger || active ? colors.white : colors.neutralFg;
  return (
    <Pressable style={styles.controlBtn} onPress={onPress}>
      <View style={[styles.controlCircle, { backgroundColor: bg }, danger && styles.endCircle]}>
        <Ionicons name={icon} size={22} color={fg} />
      </View>
      <Text style={styles.controlLabel}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.neutralBgAlt },
  appBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.l,
    paddingBottom: spacing.m,
    backgroundColor: colors.brandPrimaryDarker,
  },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.15)',
  },
  appBarCenter: { flex: 1, alignItems: 'center' },
  appBarTitle: { ...typography.subtitle, color: colors.white },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: 2 },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.msGreen },
  statusText: { ...typography.caption, color: colors.brandPrimaryLight, letterSpacing: 0.5 },
  participants: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.l,
    backgroundColor: colors.brandPrimaryDarker,
  },
  participant: { alignItems: 'flex-start', width: 90, gap: 2 },
  participantName: { ...typography.captionStrong, color: colors.white, marginTop: spacing.xs },
  participantLang: { ...typography.caption, color: colors.brandPrimaryLight },
  bridgeIcon: { alignItems: 'center', gap: 2 },
  bridgeLabel: { ...typography.caption, color: colors.brandPrimaryLight },
  segment: {
    flexDirection: 'row',
    margin: spacing.l,
    marginBottom: spacing.s,
    backgroundColor: colors.neutralBgHover,
    borderRadius: radius.l,
    padding: 3,
  },
  segmentBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.s,
    borderRadius: radius.m,
  },
  segmentBtnActive: { backgroundColor: colors.neutralBg, ...shadow.card },
  segmentText: { ...typography.bodyStrong, color: colors.neutralFg2 },
  segmentTextActive: { color: colors.brandPrimary },
  segmentBadge: {
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 5,
    backgroundColor: colors.msRed,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentBadgeText: { ...typography.caption, color: colors.white, fontWeight: '700' },
  body: { flex: 1 },
  bodyContent: { padding: spacing.l, paddingBottom: spacing.huge },
  typingRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingVertical: spacing.s },
  typingDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.brandPrimary },
  typingText: { ...typography.caption, color: colors.neutralFg2, marginLeft: spacing.s },
  emptyInsights: {
    alignItems: 'center',
    padding: spacing.xxl,
    gap: spacing.m,
    backgroundColor: colors.neutralBg,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.neutralStroke,
  },
  emptyText: { ...typography.body, color: colors.neutralFg2, textAlign: 'center' },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingTop: spacing.m,
    paddingHorizontal: spacing.l,
    backgroundColor: colors.neutralBg,
    borderTopWidth: 1,
    borderTopColor: colors.neutralStroke,
  },
  controlBtn: { alignItems: 'center', gap: spacing.xs },
  controlCircle: {
    width: 52,
    height: 52,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  endCircle: { transform: [{ rotate: '135deg' }] },
  controlLabel: { ...typography.caption, color: colors.neutralFg2 },
  wakeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.s,
    backgroundColor: colors.brandPrimary,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.m,
    borderRadius: radius.pill,
    ...shadow.card,
  },
  wakeText: { ...typography.bodyStrong, color: colors.white },
  participantsMulti: { backgroundColor: colors.brandPrimaryDarker, paddingVertical: spacing.l },
  participantsScroll: { paddingHorizontal: spacing.xl, alignItems: 'center', gap: spacing.l },
  introWrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', paddingHorizontal: spacing.l },
  introCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.s,
    backgroundColor: colors.darkBg,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.l,
    paddingVertical: spacing.s,
    ...shadow.raised,
  },
  recDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.msRed },
  introText: { ...typography.caption, color: colors.white, flexShrink: 1 },
  heyBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  heySheetWrap: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  heySheet: {
    backgroundColor: colors.neutralBg,
    borderTopLeftRadius: radius.xxl,
    borderTopRightRadius: radius.xxl,
    paddingHorizontal: spacing.l,
    paddingTop: spacing.s,
    maxHeight: 520,
  },
  grabber: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.neutralStroke2,
    marginBottom: spacing.m,
  },
  heyHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.m, marginBottom: spacing.s },
  heyBadge: {
    width: 34,
    height: 34,
    borderRadius: radius.pill,
    backgroundColor: colors.brandPrimary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heyTitle: { ...typography.subtitle, color: colors.neutralFg },
  heySub: { ...typography.caption, color: colors.neutralFg2 },
  heyBody: { maxHeight: 240 },
  heyHint: { ...typography.body, color: colors.neutralFg3, textAlign: 'center', paddingVertical: spacing.l },
  heyQ: { alignSelf: 'flex-end', backgroundColor: colors.brandPrimary, borderRadius: radius.l, paddingHorizontal: spacing.m, paddingVertical: spacing.s, maxWidth: '85%' },
  heyQText: { ...typography.body, color: colors.white },
  heyA: {
    flexDirection: 'row',
    gap: spacing.s,
    alignSelf: 'flex-start',
    backgroundColor: colors.neutralBgHover,
    borderRadius: radius.l,
    paddingHorizontal: spacing.m,
    paddingVertical: spacing.s,
    maxWidth: '90%',
  },
  heyAText: { ...typography.body, color: colors.neutralFg, flexShrink: 1, lineHeight: 20 },
  heyChips: { gap: spacing.s, paddingVertical: spacing.s },
  heyChip: {
    backgroundColor: colors.brandPrimaryTint,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.m,
    paddingVertical: spacing.s,
  },
  heyChipText: { ...typography.caption, color: colors.brandPrimaryDarker, fontWeight: '600' },
  heyInputRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.s, marginTop: spacing.s },
  heyInput: {
    flex: 1,
    ...typography.body,
    color: colors.neutralFg,
    backgroundColor: colors.neutralBgHover,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.l,
    height: 46,
  },
  heySend: {
    width: 46,
    height: 46,
    borderRadius: radius.pill,
    backgroundColor: colors.brandPrimary,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
