import type { DocumentPickerAsset } from 'expo-document-picker';
import * as DocumentPicker from 'expo-document-picker';
import { File as FsFile } from 'expo-file-system';
import { router, useLocalSearchParams } from 'expo-router';
import { Check, CircleAlert, FilePlus2, FileText, FileUp, Image as ImageIcon, Presentation, RefreshCw, ScrollText, ShieldCheck, PenLine, Sparkles, X } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Chip, EmptyState, Heading, Icon, SubjectThumb, TopBar, Txt } from '@/components/ui';
import { Font, Type } from '@/constants/theme';
import { IS_AR, t as tt } from '@/i18n';
import { allTargetSubjects, getSubject, stageName, UPLOADS_SUBJECT } from '@/data/content';
import { newBlankBooklet } from '@/lib/editor';
import { ACCEPTED_TYPES, convertFile, MAX_UPLOAD_MB, readAssetBytes, type ImportOptions } from '@/lib/import';
import { publishBooklet } from '@/lib/publish';
import { loadPdf, makePart, partRanges, SPLIT_FROM_PAGES } from '@/lib/split-pdf';
import { saveCatalog } from '@/components/admin/subjects';
import { log } from '@/lib/log';
import { ENKIDU_PROMPT } from '@/server/prompt';
import { useApp } from '@/store/app-store';

const STEPS = ['Uploading your file', 'Reading every page', 'Designing the booklet', 'Writing questions for each topic', 'Placing images', 'Almost done'];
const FORMATS = [
  { icon: FileText, label: 'PDF' },
  { icon: ScrollText, label: 'Word' },
  { icon: Presentation, label: 'PowerPoint' },
  { icon: ImageIcon, label: 'Image' },
  { icon: FileText, label: 'Text' },
];

export default function ImportScreen() {
  const app = useApp();
  const p = app.palette;
  const insets = useSafeAreaInsets();
  const { shared, sharedUri, subjectId: preset } = useLocalSearchParams<{ shared?: string; sharedUri?: string; subjectId?: string }>();
  // Premium students build booklets for their own library only (no subject picking, no Studio).
  const personal = !app.canUpload;
  const [file, setFile] = useState<DocumentPickerAsset | null>(null);
  // Big sources: page count of the PDF, and how it is cut into parts.
  const [pages, setPages] = useState<number | null>(null);
  const [perPart, setPerPart] = useState('30');
  const [startPart, setStartPart] = useState('1');
  const [autoPublish, setAutoPublish] = useState(true);
  const [parts, setParts] = useState<{ k: number; total: number; from: number; to: number; done: number; failed: number[] } | null>(null);
  const [opts, setOpts] = useState<ImportOptions>({ design: 'enhanced', questionsPerTopic: 5, subjectId: preset && getSubject(preset) ? preset : UPLOADS_SUBJECT.id });
  const [state, setState] = useState<{ phase: 'idle' | 'working' | 'error'; error?: string; step: number; retrying?: boolean }>({ phase: 'idle', step: 0 });
  const abort = useRef<AbortController | null>(null);
  // Number of topics (empty = like the file) and this booklet's own prompt (null = the fixed prompt).
  const [topicsText, setTopicsText] = useState('');
  const topicsCount = Math.min(40, Math.max(1, Number(topicsText) || 0));
  const [ownPrompt, setOwnPrompt] = useState<string | null>(null);
  // Shortening in % (empty or 0 = no shortening: the AI only reorganises).
  const [shortenText, setShortenText] = useState('');
  const shorten = Math.min(90, Math.max(0, Number(shortenText) || 0));
  const [promptHeight, setPromptHeight] = useState(240);

  useEffect(() => {
    if (state.phase !== 'working') return;
    const iv = setInterval(() => setState((s) => (s.phase === 'working' ? { ...s, step: Math.min(STEPS.length - 1, s.step + 1) } : s)), 5000);
    return () => clearInterval(iv);
  }, [state.phase]);
  useEffect(() => () => abort.current?.abort(), []);

  // A PDF shared to Booklit from another app (installed web app share sheet, or Android "Open with").
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (Platform.OS === 'web' && shared && typeof caches !== 'undefined') {
          const cache = await caches.open('booklit-shared');
          const res = await cache.match('/shared-file');
          if (!res) return;
          const blob = await res.blob();
          const name = decodeURIComponent(res.headers.get('X-File-Name') || 'Shared file.pdf');
          const f = new File([blob], name, { type: blob.type || 'application/pdf' });
          await cache.delete('/shared-file');
          if (!cancelled) setFile({ name, size: f.size, mimeType: f.type, uri: URL.createObjectURL(f), file: f, lastModified: Date.now() });
        } else if (sharedUri) {
          const f = new FsFile(sharedUri);
          const raw = decodeURIComponent(sharedUri.split('/').pop() ?? '');
          const name = /\.pdf$/i.test(raw) ? raw.split(':').pop()! : 'Shared file.pdf';
          if (!cancelled) setFile({ name, size: f.size ?? undefined, mimeType: 'application/pdf', uri: sharedUri, lastModified: Date.now() });
        }
      } catch (e) {
        log('error', 'share', 'Could not open shared file', { message: (e as Error).message });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [shared, sharedUri]);

  if (!app.canAddFiles) {
    return (
      <View style={{ flex: 1, backgroundColor: p.bg }}>
        <TopBar title="My files" />
        <EmptyState
          icon={ShieldCheck}
          title="A Premium feature"
          text="With Premium you can turn your own PDFs and notes into Booklit booklets, and open any PDF with Booklit from other apps."
          action="See plans"
          onAction={() => router.replace({ pathname: '/settings/[key]', params: { key: 'account' } })}
        />
      </View>
    );
  }

  const pick = async () => {
    const res = await DocumentPicker.getDocumentAsync({ type: ACCEPTED_TYPES, copyToCacheDirectory: true, multiple: false });
    if (res.canceled || !res.assets?.[0]) return;
    const asset = res.assets[0];
    const pdf = /\.pdf$/i.test(asset.name) || asset.mimeType === 'application/pdf';
    // PDFs can be big books (they are cut into parts on the device); other files keep the server's limit.
    const limit = pdf ? 400 : MAX_UPLOAD_MB;
    if (asset.size && asset.size > limit * 1024 * 1024) {
      setState({ phase: 'error', error: `This file is larger than ${limit} MB. Please upload a smaller file or split it.`, step: 0 });
      return;
    }
    setFile(asset);
    setPages(null);
    setState({ phase: 'idle', step: 0 });
    if (pdf) {
      try {
        const doc = await loadPdf(await readAssetBytes(asset));
        setPages(doc.getPageCount());
      } catch {
        setPages(null);
      }
    }
  };

  const splitting = !!pages && pages > SPLIT_FROM_PAGES;
  const partSize = Math.min(80, Math.max(5, Number(perPart) || 30));
  const partCount = pages ? Math.ceil(pages / partSize) : 0;

  /** Big source: cut it into parts on the device and convert them one after another (each its own booklet). */
  const buildParts = async () => {
    if (!file || !pages) return;
    const subjectId = personal ? UPLOADS_SUBJECT.id : opts.subjectId ?? UPLOADS_SUBJECT.id;
    const publish = !personal && autoPublish && subjectId !== UPLOADS_SUBJECT.id;
    const base = file.name.replace(/\.pdf$/i, '').trim();
    setState({ phase: 'working', step: 0 });
    // Web: keep the screen on while it works (it can take a while).
    let lock: { release: () => Promise<void> } | null = null;
    try {
      lock = Platform.OS === 'web' ? await (navigator as unknown as { wakeLock?: { request: (t: string) => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request('screen').catch(() => null) ?? null : null;
    } catch {
      lock = null;
    }
    const failed: number[] = [];
    const ids: string[] = [];
    abort.current = new AbortController();
    try {
      const src = await loadPdf(await readAssetBytes(file));
      const ranges = partRanges(pages, partSize);
      const first = Math.min(ranges.length, Math.max(1, Number(startPart) || 1));
      let done = 0;
      for (let k = first; k <= ranges.length; k++) {
        if (abort.current.signal.aborted) break;
        const r = ranges[k - 1];
        setParts({ k, total: ranges.length, from: r.from, to: r.to, done, failed: [...failed] });
        setState((st) => ({ ...st, step: 0, retrying: false }));
        // A heavy part comes back as smaller pieces of the same pages.
        const pieces = await makePart(src, r.from, r.to);
        for (const [pi, piece] of pieces.entries()) {
          const label = pieces.length > 1 ? `${k}.${pi + 1}` : `${k}`;
          const name = `${base} — ${IS_AR ? 'الجزء' : 'Part'} ${label} (${IS_AR ? 'ص' : 'pp.'} ${piece.from}–${piece.to}).pdf`;
          const asset = { ...file, name, size: piece.bytes.length, mimeType: 'application/pdf', file: undefined } as DocumentPickerAsset;
          let ok = false;
          for (let attempt = 0; attempt < 2 && !ok && !abort.current.signal.aborted; attempt++) {
            try {
              const { booklet } = await convertFile(asset, { ...opts, bytes: piece.bytes, subjectId, unlimited: app.canUpload, topics: topicsText ? topicsCount : null, shorten }, abort.current.signal, (stage) => {
                if (stage === 'images') setState((st) => ({ ...st, step: Math.max(st.step, 4), retrying: false }));
                if (stage === 'retrying') setState((st) => ({ ...st, step: 2, retrying: true }));
              });
              const named = { ...booklet, title: `${base} — ${IS_AR ? 'الجزء' : 'Part'} ${label}: ${booklet.title}`.slice(0, 180) };
              app.addImported(named);
              ids.push(named.id);
              if (publish) {
                const out = await publishBooklet(named, []);
                app.markPublished(out);
                // Keep the parts in order for students.
                const cur = app.catalog.order[subjectId] ?? [];
                await saveCatalog(app, { ...app.catalog, order: { ...app.catalog.order, [subjectId]: [...cur.filter((x) => !ids.includes(x)), ...ids] } }).catch(() => {});
              }
              ok = true;
            } catch (e) {
              log('error', 'upload', `Part ${label} failed`, { error: (e as Error).message });
            }
          }
          if (!ok) failed.push(k);
        }
        done++;
        setParts({ k, total: ranges.length, from: r.from, to: r.to, done, failed: [...failed] });
      }
      const msg = failed.length
        ? IS_AR
          ? `انتهى: ${ids.length} جزءاً جاهزاً. فشلت الأجزاء: ${[...new Set(failed)].join('، ')}. أعد رفع الملف واختر «ابدأ من الجزء» لإكمالها.`
          : `Finished: ${ids.length} parts ready. These parts failed: ${[...new Set(failed)].join(', ')}. Upload the file again and use “Start from part” to finish them.`
        : IS_AR
          ? `انتهى: ${ids.length} جزءاً جاهزاً${publish ? ' ومنشوراً للطلاب' : ''}.`
          : `Finished: ${ids.length} parts ready${publish ? ' and published to students' : ''}.`;
      if (Platform.OS === 'web') window.alert(msg);
      else Alert.alert(IS_AR ? 'مصدر كبير' : 'Big source', msg);
      router.replace({ pathname: '/subject/[id]', params: { id: subjectId } });
    } catch (e) {
      setState({ phase: 'error', error: (e as Error).message || 'Something went wrong. Please try again.', step: 0 });
    } finally {
      setParts(null);
      await lock?.release().catch(() => {});
    }
  };

  const build = async () => {
    if (!file) return;
    if (splitting) return buildParts();
    setState({ phase: 'working', step: 0 });
    abort.current = new AbortController();
    // Up to two conversions (the app checks the first and may ask once more).
    const timer = setTimeout(() => abort.current?.abort(), 9 * 60 * 1000);
    try {
      const { booklet, length } = await convertFile(file, { ...opts, subjectId: personal ? UPLOADS_SUBJECT.id : opts.subjectId, unlimited: app.canUpload, topics: topicsText ? topicsCount : null, shorten, prompt: ownPrompt !== null && ownPrompt.trim() && ownPrompt.trim() !== ENKIDU_PROMPT.trim() ? ownPrompt : undefined }, abort.current.signal, (stage) => {
        if (stage === 'images') setState((st) => ({ ...st, step: Math.max(st.step, 4), retrying: false }));
        if (stage === 'retrying') setState((st) => ({ ...st, step: 2, retrying: true }));
      });
      app.addImported(booklet);
      if (length) {
        const n = (x: number) => x.toLocaleString('en-US');
        const cov = length.coverage;
        const miss = length.missing.slice(0, 12).join('، ');
        const msg = IS_AR
          ? [
              `الأصل ${n(length.sourceWords)} كلمة ← الملزمة ${n(length.outputWords)} كلمة.`,
              cov !== null ? `المعلومات المحفوظة: ${cov}% من مصطلحات الأصل وأرقامه.` : '',
              length.shorten > 0 ? `الاختصار الفعلي ${Math.max(0, length.actualPct)}% (المطلوب ${length.shorten}%).` : 'بدون اختصار.',
              length.retried ? 'أُعيد التحويل مرة ثانية تلقائياً لأن الأولى ابتعدت عن المطلوب.' : '',
              length.restored ? `أُضيفت ${length.restored} جملة من الأصل كما هي، كان الذكاء الاصطناعي قد أسقطها (في نهاية مواضيعها تحت «تفاصيل إضافية من النص الأصلي»).` : '',
              length.ok ? '' : `النتيجة ما زالت بعيدة عن المطلوب. يمكنك إعادة التحويل أو تعديل الملزمة.${length.shorten <= 0 && miss ? `\nمن الكلمات غير الموجودة: ${miss}` : ''}`,
            ]
          : [
              `Source ${n(length.sourceWords)} words → booklet ${n(length.outputWords)} words.`,
              cov !== null ? `Information kept: ${cov}% of the source's terms and numbers.` : '',
              length.shorten > 0 ? `Actual shortening ${Math.max(0, length.actualPct)}% (asked ${length.shorten}%).` : 'No shortening.',
              length.retried ? 'Converted a second time automatically, because the first result was off.' : '',
              length.restored ? `${length.restored} sentences the AI left out were added back word for word (at the end of their topics, under "Additional details from the original").` : '',
              length.ok ? '' : `Still off target. You can convert again or edit the booklet.${length.shorten <= 0 && miss ? `\nSome missing words: ${miss}` : ''}`,
            ];
        const text = msg.filter(Boolean).join('\n');
        if (Platform.OS === 'web') window.alert(text);
        else Alert.alert(IS_AR ? 'فحص الملزمة' : 'Booklet check', text);
      }
      router.replace({ pathname: '/subject/[id]', params: { id: personal ? UPLOADS_SUBJECT.id : opts.subjectId ?? UPLOADS_SUBJECT.id, booklet: booklet.id } });
    } catch (e) {
      const aborted = (e as Error).name === 'AbortError';
      if (aborted) log('error', 'upload', 'Timed out or cancelled', { name: file.name, size: file.size });
      setState({ phase: 'error', error: aborted ? 'The conversion took too long. Try a shorter file.' : (e as Error).message || 'Something went wrong. Please try again.', step: 0 });
    } finally {
      clearTimeout(timer);
    }
  };

  // The subject chosen from the dashboard comes first; the master's section is included.
  const targets = [UPLOADS_SUBJECT, ...allTargetSubjects()];
  const subjects = preset ? [...targets.filter((s) => s.id === preset), ...targets.filter((s) => s.id !== preset)] : targets;
  const working = state.phase === 'working';

  return (
    <View style={{ flex: 1, backgroundColor: p.bg }}>
       <TopBar title={personal ? 'My files' : 'New booklet'} onBack={() => { abort.current?.abort(); router.back(); }} />
      <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 4, paddingBottom: insets.bottom + 120 }}>
        <Heading light="Upload a file," strong="AI builds the booklet." size={24} />
        <Txt muted size={Type.small} style={{ marginTop: 8, lineHeight: 20 }}>
          Any language. The original text is kept, split into topics, designed for reading, with questions for every topic and the images from the file.
        </Txt>

        {/* 1. File */}
        <StepLabel n={1} label="Choose the file" done={!!file} />
        {working ? (
          <View style={[styles.zone, { backgroundColor: p.surface }]}>
            <ActivityIndicator color={p.primary} />
            <Txt weight="semibold" style={{ marginTop: 12 }} numberOfLines={1}>{file?.name}</Txt>
            {parts ? (
              <View style={{ alignSelf: 'stretch', marginTop: 12, gap: 6 }}>
                <Txt weight="semibold" color={p.primary} style={{ textAlign: 'center' }}>
                  {IS_AR ? `الجزء ${parts.k} من ${parts.total} · الصفحات ${parts.from}–${parts.to}` : `Part ${parts.k} of ${parts.total} · pages ${parts.from}–${parts.to}`}
                </Txt>
                <View style={[styles.partBar, { backgroundColor: p.surfaceAlt }]}>
                  <View style={{ width: `${Math.round((parts.done / parts.total) * 100)}%`, height: '100%', backgroundColor: p.primary, borderRadius: 3 }} />
                </View>
                {parts.failed.length ? <Txt size={Type.tiny} color="#E5484D" style={{ textAlign: 'center' }}>{IS_AR ? `أجزاء فشلت: ${parts.failed.join('، ')}` : `Failed parts: ${parts.failed.join(', ')}`}</Txt> : null}
                <Pressable onPress={() => abort.current?.abort()} style={{ alignSelf: 'center', padding: 6 }}>
                  <Txt size={Type.tiny} muted>{IS_AR ? 'إيقاف بعد هذا الجزء' : 'Stop after this part'}</Txt>
                </Pressable>
              </View>
            ) : null}
            <View style={{ marginTop: 14, gap: 8, alignSelf: 'stretch' }}>
              {STEPS.map((s, i) => (
                <View key={s} style={styles.step}>
                  <View style={[styles.dot, { backgroundColor: i < state.step ? p.primary : i === state.step ? p.primary + '66' : p.surfaceAlt }]}>
                    {i < state.step ? <Icon as={Check} size={9} color="#fff" stroke={2.4} /> : null}
                  </View>
                  <Txt size={Type.small} color={i <= state.step ? p.text : p.textFaint}>{s}</Txt>
                </View>
              ))}
            </View>
            {state.retrying ? (
              <Txt size={Type.small} color={p.primary} style={{ marginTop: 14, textAlign: 'center' }}>
                Checking against the original: a second pass to restore what was missing.
              </Txt>
            ) : null}
            <Txt faint size={Type.tiny} style={{ marginTop: 14, textAlign: 'center' }}>Long files take a minute or two. Keep the app open.</Txt>
          </View>
        ) : file ? (
          <View style={[styles.fileRow, { backgroundColor: p.surface }]}>
            <View style={[styles.fileIcon, { backgroundColor: p.primarySoft }]}>
              <Icon as={FileText} size={20} color={p.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Txt weight="semibold" numberOfLines={1}>{file.name}</Txt>
              <Txt faint size={Type.tiny}>{file.size ? (file.size < 1024 * 1024 ? `${Math.max(1, Math.round(file.size / 1024))} KB` : `${(file.size / 1024 / 1024).toFixed(1)} MB`) : ''}</Txt>
            </View>
            {pages ? <Txt faint size={Type.tiny}>{IS_AR ? `${pages} صفحة` : `${pages} pages`}</Txt> : null}
            <Pressable onPress={pick} hitSlop={8} style={styles.iconBtn} accessibilityLabel="Change file">
              <Icon as={RefreshCw} size={17} />
            </Pressable>
            <Pressable onPress={() => setFile(null)} hitSlop={8} style={styles.iconBtn} accessibilityLabel="Remove file">
              <Icon as={X} size={17} />
            </Pressable>
          </View>
        ) : (
          <Pressable onPress={pick} style={({ pressed }) => [styles.zone, styles.dashed, { borderColor: p.primary + '55', backgroundColor: p.surface }, pressed && { opacity: 0.85 }]}>
            <View style={[styles.bigIcon, { backgroundColor: p.primarySoft }]}>
              <Icon as={FileUp} size={24} color={p.primary} />
            </View>
            <Txt weight="semibold" size={Type.h2} style={{ marginTop: 12 }}>Choose a file</Txt>
            <Txt muted size={Type.tiny} style={{ marginTop: 3 }}>Up to {MAX_UPLOAD_MB} MB</Txt>
            <View style={styles.formats}>
              {FORMATS.map((f) => (
                <View key={f.label} style={[styles.format, { backgroundColor: p.surfaceAlt }]}>
                  <Icon as={f.icon} size={12} color={p.textMuted} />
                  <Txt size={Type.tiny} muted>{f.label}</Txt>
                </View>
              ))}
            </View>
          </Pressable>
        )}

        {!working && splitting ? (
          <View style={[styles.split, { backgroundColor: p.surface, borderColor: p.primary + '44' }]}>
            <Txt weight="semibold">{IS_AR ? `مصدر كبير: ${pages} صفحة` : `Big source: ${pages} pages`}</Txt>
            <Txt muted size={Type.small} style={{ lineHeight: 19 }}>
              {IS_AR
                ? `يُقسَّم على جهازك إلى ${partCount} جزءاً، كل جزء ملزمة مستقلة بالترتيب. أبقِ التطبيق مفتوحاً حتى ينتهي (قرابة دقيقة لكل جزء).`
                : `It is cut on your device into ${partCount} parts; each part becomes its own booklet, in order. Keep the app open until it finishes (about a minute per part).`}
            </Txt>
            <View style={styles.splitRow}>
              <Txt size={Type.small} style={{ flex: 1 }}>{IS_AR ? 'صفحات كل جزء' : 'Pages per part'}</Txt>
              <TextInput value={perPart} onChangeText={(v) => setPerPart(v.replace(/[^0-9]/g, '').slice(0, 2))} keyboardType="number-pad" style={[styles.number, { width: 64, borderColor: p.border, color: p.text, fontFamily: Font.semibold }]} />
            </View>
            <View style={styles.splitRow}>
              <Txt size={Type.small} style={{ flex: 1 }}>{IS_AR ? 'ابدأ من الجزء (لإكمال تحويل توقف)' : 'Start from part (to finish a stopped run)'}</Txt>
              <TextInput value={startPart} onChangeText={(v) => setStartPart(v.replace(/[^0-9]/g, '').slice(0, 3))} keyboardType="number-pad" style={[styles.number, { width: 64, borderColor: p.border, color: p.text, fontFamily: Font.semibold }]} />
            </View>
            {!personal ? (
              <Pressable onPress={() => setAutoPublish(!autoPublish)} style={styles.splitRow}>
                <View style={[styles.check, { borderColor: autoPublish ? p.primary : p.border, backgroundColor: autoPublish ? p.primary : 'transparent' }]}>
                  {autoPublish ? <Icon as={Check} size={12} color="#fff" stroke={2.4} /> : null}
                </View>
                <Txt size={Type.small} style={{ flex: 1 }}>{IS_AR ? 'انشر كل جزء للطلاب حين يجهز' : 'Publish each part to students when it is ready'}</Txt>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {!working ? (
          <>
            {personal ? null : (<>
            {/* 2. Subject */}
            <StepLabel n={2} label="Where does it go?" done />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20 }} contentContainerStyle={{ gap: 10, paddingHorizontal: 20 }}>
              {subjects.map((s) => {
                const on = opts.subjectId === s.id;
                return (
                  <Pressable key={s.id} onPress={() => setOpts({ ...opts, subjectId: s.id })} style={[styles.subject, { backgroundColor: p.surface, borderColor: on ? p.primary : 'transparent' }]}>
                    <SubjectThumb subjectId={s.id} size={64} radius={14} />
                    <Txt weight={on ? 'semibold' : 'medium'} size={Type.tiny} numberOfLines={2} style={{ textAlign: 'center' }} color={on ? p.primary : p.text}>{s.name}</Txt>
                    <Txt faint size={10}>{s.id === UPLOADS_SUBJECT.id ? 'Studio' : stageName(s.stageId)}</Txt>
                  </Pressable>
                );
              })}
            </ScrollView>
            </>)}

            {/* 3. Number of topics */}
            <StepLabel n={personal ? 2 : 3} label="Number of topics" done />
            <View style={[styles.ask, { backgroundColor: p.surface }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <TextInput
                  value={topicsText}
                  onChangeText={(v) => setTopicsText(v.replace(/[^0-9]/g, '').slice(0, 2))}
                  keyboardType="number-pad"
                  placeholder="—"
                  placeholderTextColor={p.textFaint}
                  style={[styles.number, { borderColor: topicsText ? p.primary : p.border, color: p.text, fontFamily: Font.semibold }]}
                />
                <Txt muted size={Type.small} style={{ flex: 1, lineHeight: 19 }}>
                  {topicsText ? (IS_AR ? `ستكون الملزمة ${topicsCount} مواضيع بالضبط.` : `The booklet will have exactly ${topicsCount} topics.`) : tt('Leave empty to follow the sections of the file.')}
                </Txt>
              </View>
            </View>

            {/* Shortening: 0 = none */}
            <StepLabel n={personal ? 3 : 4} label="Shortening" done />
            <View style={[styles.ask, { backgroundColor: p.surface }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <TextInput
                    value={shortenText}
                    onChangeText={(v) => setShortenText(v.replace(/[^0-9]/g, '').slice(0, 2))}
                    keyboardType="number-pad"
                    placeholder="0"
                    placeholderTextColor={p.textFaint}
                    style={[styles.number, { borderColor: shorten ? p.primary : p.border, color: p.text, fontFamily: Font.semibold }]}
                  />
                  <Txt weight="semibold" size={Type.h2}>%</Txt>
                </View>
                <Txt muted size={Type.small} style={{ flex: 1, lineHeight: 19 }}>
                  {shorten
                    ? IS_AR
                      ? `يختصر الملزمة ${shorten}% ويحتفظ بنحو ${100 - shorten}% من طولها. يقاس الطول بعد التحويل ويُعاد إن ابتعد.`
                      : `Shortens by ${shorten}%, keeping about ${100 - shorten}% of the length. The length is checked after converting.`
                    : tt('0 = no shortening: the AI only reorganises, nothing is removed.')}
                </Txt>
              </View>
            </View>

            {/* 4. Questions */}
            <StepLabel n={personal ? 4 : 5} label="Questions per topic" done />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {[3, 5, 8].map((n) => (
                <Chip key={n} label={`${n} questions`} active={opts.questionsPerTopic === n} onPress={() => setOpts({ ...opts, questionsPerTopic: n })} />
              ))}
            </View>

            {/* 5. The prompt stays hidden: one button shows it for this booklet only */}
            {ownPrompt === null ? (
              <Pressable onPress={() => setOwnPrompt(ENKIDU_PROMPT)} style={({ pressed }) => [styles.changePrompt, { borderColor: p.border }, pressed && { opacity: 0.8 }]}>
                <Icon as={PenLine} size={16} color={p.primary} />
                <Txt weight="semibold" size={Type.small} color={p.primary}>Change prompt</Txt>
              </Pressable>
            ) : (
              <View style={[styles.ask, { backgroundColor: p.surface, borderWidth: 1.5, borderColor: p.primary, marginTop: 22 }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <Txt weight="semibold" size={Type.small} style={{ flex: 1 }}>Prompt for this booklet only</Txt>
                  <Pressable onPress={() => setOwnPrompt(null)} style={[styles.promptBtn, { backgroundColor: p.surfaceAlt }]}>
                    <Txt weight="semibold" size={Type.tiny}>Cancel</Txt>
                  </Pressable>
                </View>
                <TextInput
                  value={ownPrompt}
                  onChangeText={(v) => setOwnPrompt(v.slice(0, 8000))}
                  multiline
                  scrollEnabled={false}
                  // The box grows with the prompt, so the whole prompt is always visible.
                  onContentSizeChange={(e) => {
                    // Web reports the box's full height (padding included); phones report the text only.
                    const next = Math.max(120, Math.ceil(e.nativeEvent.contentSize.height) + (Platform.OS === 'web' ? 2 : 28));
                    setPromptHeight((h) => (Math.abs(next - h) > 4 ? next : h));
                  }}
                  style={[styles.instructions, { borderColor: p.border, color: p.text, fontFamily: Font.regular, height: promptHeight, lineHeight: 21 }]}
                />
              </View>
            )}
          </>
        ) : null}

        {state.phase === 'error' ? (
          <View style={[styles.error, { backgroundColor: p.dangerSoft }]}>
            <Icon as={CircleAlert} size={18} color="#E5484D" />
            <View style={{ flex: 1 }}>
              <Txt weight="semibold" size={Type.small} color="#E5484D">Couldn&apos;t build the booklet</Txt>
              <Txt size={Type.small} color="#B4363A" style={{ marginTop: 2, lineHeight: 19 }}>{state.error}</Txt>
              <Pressable onPress={() => router.push('/error-log')} hitSlop={8} style={{ marginTop: 8 }}>
                <Txt weight="semibold" size={Type.small} color="#E5484D">View & share error log →</Txt>
              </Pressable>
            </View>
          </View>
        ) : null}

        {!working && !personal ? (
          <Button
            label="Or start an empty booklet"
            icon={FilePlus2}
            variant="outline"
            style={{ marginTop: 22 }}
            onPress={() => {
              const b = { ...newBlankBooklet(), subjectId: opts.subjectId };
              app.addImported(b);
              router.replace({ pathname: '/editor/[bookletId]', params: { bookletId: b.id } });
            }}
          />
        ) : null}
      </ScrollView>

      {!working ? (
        <View style={[styles.footer, { paddingBottom: insets.bottom + 12, backgroundColor: p.bg }]}>
          <Button label={file ? 'Build booklet with AI' : 'Choose a file first'} icon={Sparkles} variant="primary" disabled={!file} onPress={build} />
        </View>
      ) : null}
    </View>
  );
}

function StepLabel({ n, label, done }: { n: number; label: string; done?: boolean }) {
  const { palette: p } = useApp();
  return (
    <View style={styles.stepLabel}>
      <View style={[styles.stepNum, { backgroundColor: done ? p.ink : p.surfaceAlt }]}>
        <Txt weight="semibold" size={11} color={done ? p.onInk : p.textMuted}>{n}</Txt>
      </View>
      <Txt weight="semibold">{label}</Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  stepLabel: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 24, marginBottom: 10 },
  stepNum: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  zone: { borderRadius: 24, padding: 22, alignItems: 'center' },
  dashed: { borderWidth: 1.5, borderStyle: 'dashed', paddingVertical: 28 },
  bigIcon: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  formats: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6, marginTop: 14 },
  format: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 999 },
  fileRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 20 },
  fileIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  partBar: { height: 6, borderRadius: 3, overflow: 'hidden' },
  split: { borderRadius: 20, borderWidth: 1, padding: 16, gap: 10, marginTop: 12 },
  splitRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  check: { width: 22, height: 22, borderRadius: 7, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  iconBtn: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
  subject: { width: 116, alignItems: 'center', gap: 6, padding: 8, borderRadius: 18, borderWidth: 1.5 },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 20, borderWidth: 1.5 },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 10, height: 10, borderRadius: 5 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dot: { width: 14, height: 14, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
  error: { flexDirection: 'row', gap: 10, padding: 14, borderRadius: 18, marginTop: 18 },
  ask: { borderRadius: 22, padding: 14, gap: 14 },
  number: { width: 64, height: 52, borderWidth: 1.5, borderRadius: 16, textAlign: 'center', fontSize: 20 },
  promptBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999 },
  changePrompt: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 22, paddingVertical: 13, borderRadius: 999, borderWidth: 1, borderStyle: 'dashed' },
  instructions: { borderWidth: 1, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 12, fontSize: 14.5, minHeight: 96, textAlignVertical: 'top' },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 20, paddingTop: 10 },
});
