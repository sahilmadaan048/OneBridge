import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  SectionList,
  Pressable,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, spacing, typography, shadow } from '../../src/theme/tokens';
import { CallListItem } from '../../src/components/CallListItem';
import { recentCalls } from '../../src/mockData';
import { CallRecord } from '../../src/types';

type Filter = 'all' | 'deals' | 'missed';

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'deals', label: 'Deals' },
  { key: 'missed', label: 'Missed' },
];

export default function HistoryScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return recentCalls.filter((c) => {
      const matchesQuery =
        !q ||
        c.title.toLowerCase().includes(q) ||
        c.speakerA.name.toLowerCase().includes(q) ||
        c.speakerB.name.toLowerCase().includes(q) ||
        (c.preview ?? '').toLowerCase().includes(q);
      const matchesFilter =
        filter === 'all' ||
        (filter === 'deals' && c.dealConfirmed) ||
        (filter === 'missed' && c.status === 'missed');
      return matchesQuery && matchesFilter;
    });
  }, [query, filter]);

  const sections = useMemo(() => groupByDay(filtered), [filtered]);
  const dealCount = recentCalls.filter((c) => c.dealConfirmed).length;

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.s }]}>
        <Text style={styles.headerTitle}>History</Text>
        <Text style={styles.headerSub}>
          {recentCalls.length} calls · {dealCount} confirmed deals
        </Text>

        {/* Search */}
        <View style={styles.searchRow}>
          <Ionicons name="search" size={18} color={colors.neutralFg3} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search calls, people, items…"
            placeholderTextColor={colors.neutralFg3}
            value={query}
            onChangeText={setQuery}
          />
          {query ? (
            <Pressable onPress={() => setQuery('')} hitSlop={8}>
              <Ionicons name="close-circle" size={18} color={colors.neutralFg3} />
            </Pressable>
          ) : null}
        </View>

        {/* Filters */}
        <View style={styles.filterRow}>
          {FILTERS.map((f) => {
            const active = filter === f.key;
            return (
              <Pressable
                key={f.key}
                onPress={() => setFilter(f.key)}
                style={[styles.filterChip, active && styles.filterChipActive]}
              >
                <Text style={[styles.filterText, active && styles.filterTextActive]}>
                  {f.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <SectionList
        sections={sections}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        stickySectionHeadersEnabled={false}
        renderSectionHeader={({ section }) => (
          <Text style={styles.sectionHeader}>{section.title}</Text>
        )}
        renderItem={({ item }) => (
          <View style={styles.itemCard}>
            <CallListItem call={item} onPress={() => router.push(`/call/${item.id}`)} />
          </View>
        )}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Ionicons name="folder-open-outline" size={36} color={colors.neutralStroke2} />
            <Text style={styles.emptyText}>No calls match your search.</Text>
          </View>
        }
      />
    </View>
  );
}

function groupByDay(calls: CallRecord[]): { title: string; data: CallRecord[] }[] {
  const today: CallRecord[] = [];
  const earlier: CallRecord[] = [];
  const dayMs = 1000 * 60 * 60 * 24;
  for (const c of calls) {
    if (Date.now() - c.startedAt < dayMs) today.push(c);
    else earlier.push(c);
  }
  const out: { title: string; data: CallRecord[] }[] = [];
  if (today.length) out.push({ title: 'Today', data: today });
  if (earlier.length) out.push({ title: 'Earlier', data: earlier });
  return out;
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.neutralBgAlt },
  header: {
    backgroundColor: colors.neutralBg,
    paddingHorizontal: spacing.l,
    paddingBottom: spacing.l,
    borderBottomWidth: 1,
    borderBottomColor: colors.neutralStroke,
  },
  headerTitle: { ...typography.display, color: colors.neutralFg },
  headerSub: { ...typography.body, color: colors.neutralFg2, marginTop: 2 },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.s,
    backgroundColor: colors.neutralBgAlt,
    borderWidth: 1,
    borderColor: colors.neutralStroke2,
    borderRadius: radius.l,
    paddingHorizontal: spacing.m,
    height: 46,
    marginTop: spacing.l,
  },
  searchInput: { flex: 1, ...typography.body, color: colors.neutralFg },
  filterRow: { flexDirection: 'row', gap: spacing.s, marginTop: spacing.m },
  filterChip: {
    paddingHorizontal: spacing.l,
    paddingVertical: spacing.s,
    borderRadius: radius.pill,
    backgroundColor: colors.neutralBgHover,
  },
  filterChipActive: { backgroundColor: colors.brandPrimary },
  filterText: { ...typography.captionStrong, color: colors.neutralFg2 },
  filterTextActive: { color: colors.white },
  listContent: { padding: spacing.l, paddingBottom: spacing.huge },
  sectionHeader: {
    ...typography.captionStrong,
    color: colors.neutralFg2,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: spacing.s,
    marginTop: spacing.s,
  },
  itemCard: {
    backgroundColor: colors.neutralBg,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.neutralStroke,
    marginBottom: spacing.m,
    ...shadow.card,
  },
  empty: { alignItems: 'center', paddingTop: spacing.huge, gap: spacing.m },
  emptyText: { ...typography.body, color: colors.neutralFg2 },
});
