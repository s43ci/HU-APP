import { router, useLocalSearchParams } from 'expo-router';
import { ArrowLeft, Bookmark, Check, ChevronRight, CloudDownload, Heart, ListChecks, Lock, Pencil, Play, Share2, Trash2, WifiOff } from 'lucide-react-native';
import { useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Chip, CircleButton, EmptyState, Icon, ProgressBar, SubjectThumb, TopBar, Txt } from '@/components/ui';
import { Type } from '@/constants/theme';
import { bookletsOf, builtinBooklet, editableCopy, getSubject, isStudioBooklet, stageName, topicsOf, topicsOfSubject, UPLOADS_SUBJECT } from '@/data/content';
import { bookletProgress, isSubjectUnlocked } from '@/lib/progress';
import { adm, confirm } from '@/components/admin/common';
import { unpublishBooklet } from '@/lib/publish';
import { bookletUrl, shareLink } from '@/lib/share';
import { accessOf, useApp } from '@/store/app-store';
import { IS_AR } from '@/i18n';

export default function SubjectScreen() {
  'use no memo'; // reads the shared content lists, which change when booklets are published or deleted
  const { id, booklet } = useLocalSearchParams<{ id: string; booklet?: string }>();
  const app = useApp();
  const p = app.palette;
  const insets = useSafeAreaInsets();
  const subject = getSubject(id);
  const list = bookletsOf(id);
  const [picked, setPicked] = useState<string | undefined>(booklet);
  const [dl, setDl] = useState<{ id: string; done: number; total: number; error?: string } | null>(null);
  const activeId = picked && list.some((b) => b.id === picked) ? picked : list[0]?.id;

  if (!subject) {
    return (
      <View style={{ flex: 1, backgroundColor: p.bg, alignItems: 'center', justifyContent: 'center' }}>
        <Txt muted>Subject not found.</Txt>
      </View>
    );
  }

  if (!isSubjectUnlocked(subject.id, app.unlockedSubjects)) {
    const premiumOnly = accessOf(subject.id, subject.isFree, app.subjectAccess) === 'premium';
    return (
      <View style={{ flex: 1, backgroundColor: p.bg }}>
        <TopBar title={subject.name} />
        <EmptyState
          icon={Lock}
          title="This subject is locked"
          text={premiumOnly ? 'This subject is for Premium subscribers.' : 'Subscribe to Pro or Premium to open this subject.'}
          action="See plans"
          onAction={() => router.replace({ pathname: '/settings/[key]', params: { key: 'account' } })}
        />
      </View>
    );
  }

  const current = list.find((b) => b.id === activeId);
  const topics = current ? topicsOf(current.id) : [];
  const pr = current ? bookletProgress(current.id, app.completedTopics, app.topicProgress) : { done: 0, total: 0, pct: 0 };
  const fav = current ? app.favoriteBooklets.includes(current.id) : false;
  const next = topics.find((t) => !app.completedTopics.includes(t.id)) ?? topics[0];
  const isUploads = subject.id === UPLOADS_SUBJECT.id;
  const studio = !!current && isStudioBooklet(current.id);

  const published = !!current && (app.published.booklets.some((b) => b.id === current.id) || current.id in app.publishedMeta);
  // Admin: delete any booklet for every student (built-in ones can be restored from the dashboard).
  // Premium students: delete their own files.
  const canDelete = !!current && (app.canUpload || (isUploads && studio && app.canAddFiles));
  const removeBooklet = async () => {
    if (!current) return;
    const forEveryone = app.canUpload && !isUploads;
    if (!(await confirm('Delete this booklet?', forEveryone ? 'It is removed for every student.' : current.title, 'Delete', true))) return;
    try {
      if (studio) {
        if (published) await unpublishBooklet(current.id);
        app.removeImported(current.id);
        // An edited built-in booklet: also remove the original for everyone.
        if (builtinBooklet(current.id) && app.canUpload) {
          const r = await adm<{ hidden: string[] }>('content.hide', { id: current.id, hidden: true });
          app.set({ hiddenBooklets: r.hidden });
        }
      } else {
        const r = await adm<{ hidden: string[] }>('content.hide', { id: current.id, hidden: true });
        app.set({ hiddenBooklets: r.hidden });
      }
      setPicked(undefined);
      void app.sync();
      if (list.length <= 1) router.back();
    } catch (e) {
      const msg = (e as Error).message;
      if (Platform.OS === 'web') window.alert(msg);
      else Alert.alert(msg);
    }
  };
  // Built-in booklets are edited through a Studio copy that keeps the same id.
  const editBooklet = () => {
    if (!current) return;
    if (!studio) {
      const copy = editableCopy(current.id);
      if (copy) app.addImported(copy);
    }
    router.push({ pathname: '/editor/[bookletId]', params: { bookletId: current.id } });
  };
  const accent = subject.color;
  const offline = !!current && app.offline.includes(current.id);
  const download = async () => {
    if (!current) return;
    setDl({ id: current.id, done: 0, total: 0 });
    try {
      await app.downloadBooklet(current.id, (done, total) => setDl({ id: current.id, done, total }));
      setDl(null);
    } catch (e) {
      setDl({ id: current.id, done: 0, total: 0, error: (e as Error).message });
    }
  };
  const downloading = !!current && dl?.id === current.id && !dl.error;
  const share = () =>
    current &&
    void shareLink(current.title, IS_AR ? `ملزمة ${current.title} على Booklit` : `${current.title} on Booklit`, bookletUrl(subject.id, current.id));

  return (
    <View style={{ flex: 1, backgroundColor: p.bg }}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 110 + insets.bottom }}>
        {/* Hero */}
        <View>
          <SubjectThumb subjectId={subject.id} width="100%" height={310 + insets.top} radius={0} />
          <View style={[styles.heroBar, { top: insets.top + 8 }]}>
            <CircleButton icon={ArrowLeft} variant="glass" label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/library'))} />
            {current ? (
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {app.canEdit && (studio || app.canUpload) ? <CircleButton icon={Pencil} variant="glass" label="Edit booklet" onPress={editBooklet} /> : null}
                {canDelete ? <CircleButton icon={Trash2} variant="glass" label="Delete booklet" onPress={() => void removeBooklet()} /> : null}
                {!isUploads ? <CircleButton icon={Share2} variant="glass" label="Share booklet" onPress={share} /> : null}
                {!isUploads ? (
                  <CircleButton icon={Heart} variant="glass" label="Save booklet" onPress={() => app.toggleFavoriteBooklet(current.id)} />
                ) : null}
              </View>
            ) : null}
          </View>
          {fav ? (
            <View style={[styles.saved, { top: insets.top + 60 }]}>
              <Heart size={12} color="#E5484D" fill="#E5484D" />
              <Txt size={Type.tiny} weight="medium" color="#17172B">Saved</Txt>
            </View>
          ) : null}
        </View>

        {/* Sheet */}
        <View style={[styles.sheet, { backgroundColor: p.bg }]}>
          <Txt weight="semibold" size={Type.title}>{isUploads ? current?.title ?? subject.name : subject.name}</Txt>
          <Txt muted size={Type.small} style={{ marginTop: 4 }}>
            {isUploads
              ? `Your upload · ${topics.length} topics · ${app.importedBooklets.find((b) => b.id === current?.id)?.language ?? ''}`
              : `${stageName(subject.stageId)} · ${list.length} booklets · ${topicsOfSubject(subject.id).length} topics`}
          </Txt>

          {!isUploads ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} style={{ marginHorizontal: -20 }}>
              {list.map((b) => (
                <Chip key={b.id} label={b.title} active={b.id === activeId} onPress={() => setPicked(b.id)} />
              ))}
            </ScrollView>
          ) : (
            <View style={{ height: 16 }} />
          )}

          {current ? (
            <>
              <View style={styles.bookletHead}>
                <View style={{ flex: 1 }}>
                  <Txt weight="semibold" size={Type.h2}>{isUploads ? 'Topics' : current.title}</Txt>
                  <Txt muted size={Type.tiny}>{pr.done} of {pr.total} topics done</Txt>
                </View>
                <Txt weight="semibold" size={Type.small} color={accent}>{Math.round(pr.pct * 100)}%</Txt>
              </View>
              <ProgressBar value={pr.pct} color={accent} />

              {/* Offline: download the booklet (master's sources must be downloaded to be read). */}
              {current.remote ? (
                <View style={[styles.dlCard, { backgroundColor: p.surface }]}>
                  <View style={[styles.dlIcon, { backgroundColor: accent + '1F' }]}>
                    <Icon as={CloudDownload} size={22} color={accent} />
                  </View>
                  <Txt weight="semibold" style={{ textAlign: 'center' }}>{IS_AR ? `هذا المصدر فيه ${current.topicsCount ?? 0} موضوعاً` : `This source has ${current.topicsCount ?? 0} topics`}</Txt>
                  <Txt muted size={Type.small} style={{ textAlign: 'center', lineHeight: 19 }}>Download it once to read it, even without internet.</Txt>
                  <Pressable disabled={downloading} onPress={download} style={[styles.dlBtn, { backgroundColor: accent, opacity: downloading ? 0.7 : 1 }]}>
                    {downloading ? <ActivityIndicator color="#fff" size="small" /> : <Icon as={CloudDownload} size={16} color="#fff" />}
                    <Txt weight="semibold" color="#fff">{downloading ? (dl?.total ? `${dl.done}/${dl.total}` : IS_AR ? 'جارٍ التنزيل…' : 'Downloading…') : IS_AR ? 'تنزيل' : 'Download'}</Txt>
                  </Pressable>
                  {dl?.error && dl.id === current.id ? <Txt size={Type.small} color="#E5484D">{dl.error}</Txt> : null}
                </View>
              ) : studio && !published ? null : (
                <View style={[styles.offRow, { backgroundColor: p.surface }]}>
                  <Icon as={offline ? WifiOff : CloudDownload} size={17} color={offline ? '#16A34A' : accent} />
                  <Txt size={Type.small} weight="medium" style={{ flex: 1 }}>
                    {offline ? (IS_AR ? 'محفوظة للقراءة بدون إنترنت' : 'Saved for reading offline') : IS_AR ? 'احفظها لتقرأها بدون إنترنت' : 'Save it to read without internet'}
                  </Txt>
                  {offline ? (
                    subject.stageId === 'master' ? (
                      <Pressable hitSlop={8} onPress={() => app.removeDownload(current.id)}>
                        <Txt size={Type.tiny} weight="semibold" color={p.textMuted}>{IS_AR ? 'حذف التنزيل' : 'Remove'}</Txt>
                      </Pressable>
                    ) : (
                      <Icon as={Check} size={16} color="#16A34A" />
                    )
                  ) : (
                    <Pressable disabled={downloading} onPress={download} style={[styles.offBtn, { backgroundColor: accent }]}>
                      {downloading ? <ActivityIndicator color="#fff" size="small" /> : null}
                      <Txt size={Type.tiny} weight="semibold" color="#fff">{downloading ? (dl?.total ? `${dl.done}/${dl.total}` : '…') : IS_AR ? 'تنزيل' : 'Download'}</Txt>
                    </Pressable>
                  )}
                </View>
              )}

              <View style={[styles.topicCard, { backgroundColor: p.surface }]}>
                {topics.map((t, i) => {
                  const done = app.completedTopics.includes(t.id);
                  const saved = app.favoriteTopics.includes(t.id);
                  return (
                    <Pressable
                      key={t.id}
                      onPress={() => router.push({ pathname: '/reader/[topicId]', params: { topicId: t.id } })}
                      style={({ pressed }) => [styles.topic, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: p.border }, pressed && { opacity: 0.6 }]}>
                      <View style={[styles.num, { backgroundColor: done ? accent : accent + '1F' }]}>
                        {done ? <Icon as={Check} size={14} color="#fff" stroke={2} /> : <Txt weight="medium" size={Type.tiny} color={accent}>{t.order}</Txt>}
                      </View>
                      <View style={{ flex: 1 }}>
                        <Txt weight="medium" numberOfLines={2}>{t.title}</Txt>
                        <Txt faint size={Type.tiny}>{t.minutes} min read</Txt>
                      </View>
                      <Pressable hitSlop={10} onPress={() => app.toggleFavoriteTopic(t.id)} accessibilityLabel="Save topic">
                        <Bookmark size={18} color={saved ? p.primary : p.textFaint} fill={saved ? p.primary : 'transparent'} strokeWidth={1.6} />
                      </Pressable>
                      <Icon as={ChevronRight} size={18} color={p.textFaint} />
                    </Pressable>
                  );
                })}
              </View>
            </>
          ) : (
            <Txt muted style={{ marginTop: 20 }}>No booklets yet.</Txt>
          )}
        </View>
      </ScrollView>

      {next ? (
        <View style={[styles.cta, { paddingBottom: insets.bottom + 12, backgroundColor: p.bg }]}>
          <Pressable
            onPress={() => router.push({ pathname: '/quiz/[topicId]', params: { topicId: next.id, mode: 'quiz' } })}
            style={({ pressed }) => [styles.ctaBtn, { backgroundColor: p.ink }, pressed && { opacity: 0.85 }]}>
            <Icon as={ListChecks} size={17} color={p.onInk} />
            <Txt weight="semibold" color={p.onInk}>Quiz</Txt>
          </Pressable>
          <Pressable
            onPress={() => router.push({ pathname: '/reader/[topicId]', params: { topicId: next.id } })}
            style={({ pressed }) => [styles.ctaBtn, { flex: 1.4, backgroundColor: accent }, pressed && { opacity: 0.85 }]}>
            <Icon as={Play} size={16} color="#fff" />
            <Txt weight="semibold" color="#fff">{pr.done ? 'Continue reading' : 'Start reading'}</Txt>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  heroBar: { position: 'absolute', left: 20, right: 20, flexDirection: 'row', justifyContent: 'space-between' },
  saved: { position: 'absolute', right: 20, flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'rgba(255,255,255,0.9)', borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4 },
  sheet: { marginTop: -28, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 22 },
  chips: { gap: 8, paddingVertical: 16, paddingHorizontal: 20 },
  bookletHead: { flexDirection: 'row', alignItems: 'flex-end', marginBottom: 10 },
  topicCard: { borderRadius: 22, paddingHorizontal: 14, marginTop: 16 },
  topic: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14 },
  dlCard: { borderRadius: 22, padding: 20, marginTop: 16, alignItems: 'center', gap: 8 },
  dlIcon: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  dlBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 22, paddingVertical: 12, borderRadius: 999, marginTop: 6 },
  offRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10, marginTop: 14 },
  offBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 },
  num: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  cta: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', gap: 10, paddingHorizontal: 20, paddingTop: 10 },
  ctaBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 999, paddingVertical: 15 },
});
