import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { Building2, GraduationCap, Lock, Plus } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { LockedModal } from '@/components/locked-modal';
import { Chip, EmptyState, Heading, Icon, Page, SubjectThumb, TabHeader, Txt } from '@/components/ui';
import { Type } from '@/constants/theme';
import { bookletsOf, deptSubjects, examSubjects, masterUnis } from '@/data/content';
import type { Subject } from '@/data/types';
import { IS_AR, t as tt } from '@/i18n';
import { isSubjectUnlocked } from '@/lib/progress';
import { accessOf, useApp } from '@/store/app-store';

/** Master's section, in two halves: the national exam (subjects) and the master departments of each university. */
export default function Masters() {
  'use no memo'; // reads the shared content lists, which change when the catalog is saved
  const app = useApp();
  const p = app.palette;
  const { width } = useWindowDimensions();
  const [half, setHalf] = useState<'exam' | 'depts'>('exam');
  const unis = masterUnis();
  const [uniId, setUniId] = useState<string | null>(null);
  const uni = unis.find((u) => u.id === uniId) ?? unis[0];
  const [locked, setLocked] = useState<Subject | null>(null);

  const cols = width >= 1000 ? 4 : width >= 700 ? 3 : 2;
  const cardW = (Math.min(width, 1100) - (width >= 768 ? 64 : 40) - 12 * (cols - 1)) / cols;
  const list = half === 'exam' ? examSubjects() : uni ? deptSubjects(uni.id) : [];

  const open = (s: Subject) =>
    isSubjectUnlocked(s.id, app.unlockedSubjects) ? router.push({ pathname: '/subject/[id]', params: { id: s.id } }) : setLocked(s);

  return (
    <Page contentStyle={width >= 768 ? { paddingHorizontal: 32, maxWidth: 1100, width: '100%', alignSelf: 'center' } : undefined}>
      <TabHeader title="Master" />
      <View style={{ marginTop: 14 }}>
        <Heading light="Your road to the" strong="master's degree." />
      </View>

      {/* The two halves */}
      <View style={styles.halves}>
        <Half icon={GraduationCap} title="National exam" sub={IS_AR ? `${examSubjects().length} مواد` : `${examSubjects().length} subjects`} active={half === 'exam'} colors={['#B8860B', '#7C2D12']} onPress={() => setHalf('exam')} />
        <Half icon={Building2} title="Master departments" sub={IS_AR ? `${unis.length} جامعة` : `${unis.length} universities`} active={half === 'depts'} colors={['#1E3A8A', '#4338CA']} onPress={() => setHalf('depts')} />
      </View>

      {half === 'depts' && unis.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 20, paddingBottom: 14 }}>
          {unis.map((u) => (
            <Chip key={u.id} label={tt(u.name)} active={uni?.id === u.id} onPress={() => setUniId(u.id)} />
          ))}
        </ScrollView>
      ) : half === 'depts' && uni ? (
        <Txt weight="semibold" muted style={{ marginBottom: 12 }}>{tt(uni.name)}</Txt>
      ) : null}

      {list.length ? (
        <View style={styles.grid}>
          {list.map((s) => {
            const n = bookletsOf(s.id).length;
            const lockedS = !isSubjectUnlocked(s.id, app.unlockedSubjects);
            return (
              <Pressable key={s.id} onPress={() => open(s)} style={({ pressed }) => [{ width: cardW }, pressed && { opacity: 0.88, transform: [{ scale: 0.985 }] }]}>
                <View style={[styles.card, { backgroundColor: p.surface, borderTopColor: s.color }]}>
                  <SubjectThumb subjectId={s.id} width={cardW - 12} height={cardW * 0.62} radius={16} />
                  <View style={styles.meta}>
                    <View style={{ flex: 1 }}>
                      <Txt weight="semibold" size={Type.small + 0.5} numberOfLines={2}>{tt(s.name)}</Txt>
                      <Txt muted size={Type.tiny}>{IS_AR ? `${n} مصدر` : `${n} sources`}</Txt>
                    </View>
                    {lockedS ? <Icon as={Lock} size={14} color={p.textMuted} /> : null}
                  </View>
                </View>
              </Pressable>
            );
          })}
        </View>
      ) : (
        <EmptyState icon={half === 'exam' ? GraduationCap : Building2} title="Nothing here yet" text="The BOOKLIT team is adding the sources. Check back soon." />
      )}

      {app.can('content') ? (
        <Pressable onPress={() => router.push({ pathname: '/admin', params: { tab: 'masters' } })} style={[styles.manage, { borderColor: p.border }]}>
          <Icon as={Plus} size={16} color={p.primary} />
          <Txt weight="semibold" size={Type.small} color={p.primary}>Manage subjects, universities and departments</Txt>
        </Pressable>
      ) : null}

      <LockedModal visible={!!locked} subjectName={locked?.name} plan={locked && accessOf(locked.id, locked.isFree, app.subjectAccess) === 'premium' ? 'premium' : 'pro'} onClose={() => setLocked(null)} />
    </Page>
  );
}

function Half({ icon, title, sub, active, colors, onPress }: { icon: typeof GraduationCap; title: string; sub: string; active: boolean; colors: [string, string]; onPress: () => void }) {
  const { palette: p } = useApp();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [{ flex: 1 }, pressed && { opacity: 0.9 }]}>
      {active ? (
        <LinearGradient colors={colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.half}>
          <Icon as={icon} size={22} color="#fff" />
          <Txt weight="semibold" color="#fff" numberOfLines={1}>{title}</Txt>
          <Txt size={Type.tiny} color="rgba(255,255,255,0.8)">{sub}</Txt>
        </LinearGradient>
      ) : (
        <View style={[styles.half, { backgroundColor: p.surface }]}>
          <Icon as={icon} size={22} color={colors[0]} />
          <Txt weight="semibold" numberOfLines={1}>{title}</Txt>
          <Txt muted size={Type.tiny}>{sub}</Txt>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  halves: { flexDirection: 'row', gap: 10, marginTop: 18, marginBottom: 16 },
  half: { borderRadius: 22, padding: 16, gap: 6, minHeight: 112, justifyContent: 'flex-end' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  card: { borderRadius: 22, padding: 6, paddingBottom: 10, borderTopWidth: 3 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 6, paddingTop: 10 },
  manage: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 22, padding: 14, borderRadius: 18, borderWidth: 1.2, borderStyle: 'dashed' },
});
