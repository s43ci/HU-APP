import { router } from 'expo-router';
import { Building2, Check, FilePlus2, GraduationCap, ListOrdered, Pencil, Plus, Trash2, X } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { Font, Type } from '@/constants/theme';
import { STAGE_COLORS } from '@/data/colors';
import { bookletsOf, deptSubjects, examSubjects, masterUnis } from '@/data/content';
import type { MasterUni, Subject } from '@/data/types';
import { IS_AR, t as tt } from '@/i18n';
import { useApp } from '@/store/app-store';
import { Card, Icon, SubjectThumb, Txt } from '../ui';
import { confirm } from './common';
import { OrderSheet, saveCatalog } from './subjects';

const slug = (s: string, prefix: string) =>
  `${prefix}-${s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 24) || 'item'}-${Math.random().toString(36).slice(2, 6)}`;

/**
 * Master's section: the national exam subjects, and the universities with their master departments.
 * Everything can be added, renamed and deleted; sources (big books) are added from "Add a source".
 */
export function Masters() {
  'use no memo'; // reads the shared content lists, which change when the catalog is saved
  const app = useApp();
  const p = app.palette;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ordering, setOrdering] = useState<Subject | null>(null);
  const [adding, setAdding] = useState<string | null>(null); // 'exam' | 'uni' | uni id (new department)

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const cat = app.catalog;
  const saveSubjects = (subjects: Subject[], unis: MasterUni[] = cat.masterUnis) => run(() => saveCatalog(app, { ...cat, subjects, masterUnis: unis }));

  const addSubject = (name: string, group: 'exam' | 'dept', parentId?: string) =>
    saveSubjects([...cat.subjects, { id: slug(name, group === 'exam' ? 'exam' : 'dept'), name, stageId: 'master', group, parentId, color: '', icon: 'book', isFree: true, description: '' }]);
  const rename = (s: Subject, name: string) => saveSubjects(cat.subjects.map((x) => (x.id === s.id ? { ...x, name } : x)));
  const remove = async (s: Subject) => {
    const n = bookletsOf(s.id).length;
    if (!(await confirm(IS_AR ? `حذف «${s.name}»؟` : `Delete “${s.name}”?`, n ? (IS_AR ? `فيه ${n} مصدر. ستختفي عن الطلاب.` : `It has ${n} sources. They will be hidden from students.`) : '', 'Delete', true))) return;
    await saveSubjects(cat.subjects.filter((x) => x.id !== s.id));
  };
  const setColor = (s: Subject, color: string) => saveSubjects(cat.subjects.map((x) => (x.id === s.id ? { ...x, color } : x)));

  const subjectRow = (s: Subject) => <SubjectRow key={s.id} s={s} busy={busy} onRename={(n) => rename(s, n)} onDelete={() => remove(s)} onOrder={() => setOrdering(s)} onColor={(c) => setColor(s, c)} />;

  return (
    <View style={{ gap: 14 }}>
      <Txt muted size={Type.small} style={{ lineHeight: 20 }}>
        The Master tab for students: the national exam subjects, and the departments of each university. Add sources (big books) to any of them: they are split into parts automatically.
      </Txt>
      {error ? <Txt size={Type.small} color="#E5484D">{error}</Txt> : null}

      {/* National exam */}
      <View style={styles.head}>
        <Icon as={GraduationCap} size={18} color={p.primary} />
        <Txt weight="semibold" size={Type.h2} style={{ flex: 1 }}>National exam</Txt>
        <AddBtn onPress={() => setAdding('exam')} />
      </View>
      {adding === 'exam' ? <NameInput placeholder="Subject name, e.g. English" onCancel={() => setAdding(null)} onSave={async (n) => { await addSubject(n, 'exam'); setAdding(null); }} /> : null}
      {examSubjects().map(subjectRow)}

      {/* Master departments */}
      <View style={[styles.head, { marginTop: 10 }]}>
        <Icon as={Building2} size={18} color={p.primary} />
        <Txt weight="semibold" size={Type.h2} style={{ flex: 1 }}>Master departments</Txt>
        <Pressable onPress={() => setAdding('uni')} style={[styles.addBtn, { backgroundColor: p.primarySoft }]}>
          <Icon as={Plus} size={14} color={p.primary} />
          <Txt weight="semibold" size={Type.tiny} color={p.primary}>University</Txt>
        </Pressable>
      </View>
      {adding === 'uni' ? (
        <NameInput
          placeholder="University name"
          onCancel={() => setAdding(null)}
          onSave={async (n) => {
            await saveSubjects(cat.subjects, [...cat.masterUnis, { id: slug(n, 'uni'), name: n }]);
            setAdding(null);
          }}
        />
      ) : null}
      {masterUnis().map((u) => (
        <Card key={u.id} style={{ padding: 12, gap: 10 }}>
          <UniHeader
            uni={u}
            busy={busy}
            onRename={(n) => saveSubjects(cat.subjects, cat.masterUnis.map((x) => (x.id === u.id ? { ...x, name: n } : x)))}
            onDelete={async () => {
              const depts = deptSubjects(u.id);
              if (!(await confirm(IS_AR ? `حذف «${u.name}» وأقسامها (${depts.length})؟` : `Delete “${u.name}” and its ${depts.length} departments?`, '', 'Delete', true))) return;
              await saveSubjects(cat.subjects.filter((x) => !(x.stageId === 'master' && x.parentId === u.id)), cat.masterUnis.filter((x) => x.id !== u.id));
            }}
            onAdd={() => setAdding(u.id)}
          />
          {adding === u.id ? <NameInput placeholder="Department name" onCancel={() => setAdding(null)} onSave={async (n) => { await addSubject(n, 'dept', u.id); setAdding(null); }} /> : null}
          {deptSubjects(u.id).map(subjectRow)}
          {!deptSubjects(u.id).length && adding !== u.id ? <Txt faint size={Type.tiny}>No departments yet.</Txt> : null}
        </Card>
      ))}

      <OrderSheet subject={ordering} onClose={() => setOrdering(null)} />
    </View>
  );
}

function SubjectRow({ s, busy, onRename, onDelete, onOrder, onColor }: { s: Subject; busy: boolean; onRename: (name: string) => void; onDelete: () => void; onOrder: () => void; onColor: (c: string) => void }) {
  const { palette: p } = useApp();
  const [edit, setEdit] = useState(false);
  const n = bookletsOf(s.id).length;
  if (edit) return <NameInput initial={s.name} placeholder="Name" onCancel={() => setEdit(false)} onSave={async (v) => { onRename(v); setEdit(false); }} />;
  return (
    <View style={[styles.subject, { backgroundColor: p.surface, borderColor: p.border }]}>
      <View style={styles.line}>
        <SubjectThumb subjectId={s.id} size={40} radius={12} />
        <View style={{ flex: 1 }}>
          <Txt weight="semibold" numberOfLines={1}>{tt(s.name)}</Txt>
          <Txt faint size={Type.tiny}>{IS_AR ? `${n} مصدر` : `${n} sources`}</Txt>
        </View>
        <Pressable hitSlop={6} disabled={busy} onPress={() => setEdit(true)} style={styles.icon}><Icon as={Pencil} size={15} color={p.textMuted} /></Pressable>
        <Pressable hitSlop={6} disabled={busy} onPress={onDelete} style={styles.icon}><Icon as={Trash2} size={15} color="#E5484D" /></Pressable>
      </View>
      <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
        <Pressable onPress={() => router.push({ pathname: '/import', params: { subjectId: s.id } })} style={[styles.addBtn, { backgroundColor: p.ink }]}>
          <Icon as={FilePlus2} size={14} color={p.onInk} />
          <Txt weight="semibold" size={Type.tiny} color={p.onInk}>Add a source</Txt>
        </Pressable>
        {n > 1 ? (
          <Pressable onPress={onOrder} style={[styles.addBtn, { backgroundColor: p.surfaceAlt }]}>
            <Icon as={ListOrdered} size={14} color={p.text} />
            <Txt weight="semibold" size={Type.tiny}>Order</Txt>
          </Pressable>
        ) : null}
        <View style={{ flex: 1 }} />
        {STAGE_COLORS.master.map((c) => (
          <Pressable key={c} disabled={busy} onPress={() => onColor(c)} hitSlop={3} style={[styles.dot, { backgroundColor: c, borderColor: s.color === c ? p.text : 'transparent' }]} />
        ))}
      </View>
    </View>
  );
}

function UniHeader({ uni, busy, onRename, onDelete, onAdd }: { uni: MasterUni; busy: boolean; onRename: (n: string) => void; onDelete: () => void; onAdd: () => void }) {
  const { palette: p } = useApp();
  const [edit, setEdit] = useState(false);
  if (edit) return <NameInput initial={uni.name} placeholder="University name" onCancel={() => setEdit(false)} onSave={async (v) => { onRename(v); setEdit(false); }} />;
  return (
    <View style={styles.line}>
      <Txt weight="bold" style={{ flex: 1 }} numberOfLines={1}>{tt(uni.name)}</Txt>
      <Pressable hitSlop={6} disabled={busy} onPress={() => setEdit(true)} style={styles.icon}><Icon as={Pencil} size={15} color={p.textMuted} /></Pressable>
      <Pressable hitSlop={6} disabled={busy} onPress={onDelete} style={styles.icon}><Icon as={Trash2} size={15} color="#E5484D" /></Pressable>
      <Pressable onPress={onAdd} style={[styles.addBtn, { backgroundColor: p.primarySoft }]}>
        <Icon as={Plus} size={14} color={p.primary} />
        <Txt weight="semibold" size={Type.tiny} color={p.primary}>Department</Txt>
      </Pressable>
    </View>
  );
}

function AddBtn({ onPress }: { onPress: () => void }) {
  const { palette: p } = useApp();
  return (
    <Pressable onPress={onPress} style={[styles.addBtn, { backgroundColor: p.primarySoft }]}>
      <Icon as={Plus} size={14} color={p.primary} />
      <Txt weight="semibold" size={Type.tiny} color={p.primary}>Subject</Txt>
    </Pressable>
  );
}

function NameInput({ initial = '', placeholder, onSave, onCancel }: { initial?: string; placeholder: string; onSave: (name: string) => Promise<void> | void; onCancel: () => void }) {
  const { palette: p } = useApp();
  const [v, setV] = useState(initial);
  const [busy, setBusy] = useState(false);
  const ok = v.trim().length >= 2;
  return (
    <View style={styles.line}>
      <TextInput
        value={v}
        onChangeText={setV}
        autoFocus
        placeholder={tt(placeholder)}
        placeholderTextColor={p.textFaint}
        onSubmitEditing={() => ok && onSave(v.trim())}
        style={[styles.input, { borderColor: p.border, color: p.text, fontFamily: Font.regular }]}
      />
      <Pressable onPress={onCancel} style={[styles.round, { backgroundColor: p.surfaceAlt }]}><Icon as={X} size={16} color={p.text} /></Pressable>
      <Pressable
        disabled={!ok || busy}
        onPress={async () => {
          setBusy(true);
          try {
            await onSave(v.trim());
          } finally {
            setBusy(false);
          }
        }}
        style={[styles.round, { backgroundColor: p.ink, opacity: ok && !busy ? 1 : 0.4 }]}>
        <Icon as={Check} size={16} color={p.onInk} />
      </Pressable>
    </View>
  );
}


const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  subject: { padding: 10, gap: 10, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth },
  icon: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center' },
  addBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 11, paddingVertical: 7, borderRadius: 999 },
  input: { flex: 1, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9, fontSize: 14 },
  round: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 20, height: 20, borderRadius: 10, borderWidth: 2 },
});
