import { Check, Crown, KeyRound, Search, ShieldPlus, Trash2, UserCog, UserPlus, X } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { Field } from '@/components/field';
import { Brand, Font, Type } from '@/constants/theme';
import { t as tt } from '@/i18n';
import { PERM_LABELS, type Account, type Perm } from '@/lib/api';
import { useApp } from '@/store/app-store';
import { Button, Card, EmptyState, Icon, Txt } from '../ui';
import { adm, confirm, Tag } from './common';

const ALL = Object.keys(PERM_LABELS) as Perm[];

const strongPassword = () => {
  const a = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  let s = '';
  for (let i = 0; i < 14; i++) s += a[Math.floor(Math.random() * a.length)];
  return `${s.slice(0, 7)}-${s.slice(7)}`;
};

export function Staff() {
  const { palette: p } = useApp();
  const [list, setList] = useState<Account[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    adm<{ staff: Account[] }>('staff.list')
      .then((d) => setList(d.staff))
      .catch((e) => setError((e as Error).message));
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const replace = (a: Account) => setList((l) => (l ? (a.kind === 'student' ? l.filter((x) => x.id !== a.id) : l.some((x) => x.id === a.id) ? l.map((x) => (x.id === a.id ? a : x)) : [...l, a]) : l));

  return (
    <View style={{ gap: 12 }}>
      <Card style={{ padding: 16, gap: 4 }}>
        <Txt weight="semibold">Moderators</Txt>
        <Txt muted size={Type.small} style={{ lineHeight: 20 }}>
          Give your team their own sign-in and choose exactly what each one can do. Only admins can add or remove moderators.
        </Txt>
      </Card>

      {error ? <Txt size={Type.small} color="#E5484D">{error}</Txt> : null}
      {list ? <Admins admins={list.filter((x) => x.kind === 'admin')} onChange={(a, removed) => (removed ? setList((l) => (l ? l.map((x) => (x.id === a.id ? a : x)) : l)) : setList((l) => (l ? [...l.filter((x) => x.id !== a.id), a] : l)))} /> : null}
      {!list ? (
        <ActivityIndicator color={p.primary} style={{ marginTop: 30 }} />
      ) : (
        <>
          {list.filter((x) => x.kind === 'staff').length === 0 && !adding ? (
            <EmptyState icon={UserCog} title="No moderators yet" text="Add a moderator to share the work: approving payments, uploading booklets and more." />
          ) : null}
          {list
            .filter((x) => x.kind === 'staff')
            .map((s) =>
              editing === s.id ? (
                <EditStaff key={s.id} staff={s} onDone={(a) => { if (a) replace(a); setEditing(null); }} />
              ) : (
                <Card key={s.id} style={{ padding: 16, gap: 10 }} onPress={() => setEditing(s.id)}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <View style={{ flex: 1 }}>
                      <Txt weight="semibold">{s.name}</Txt>
                      <Txt muted size={Type.tiny} selectable>{s.email}</Txt>
                    </View>
                    {s.blocked ? <Tag label="Suspended" color={Brand.danger} /> : <Tag label="Moderator" color={p.primary} />}
                  </View>
                  <View style={styles.chips}>
                    {s.perms.length ? s.perms.map((k) => <Tag key={k} label={PERM_LABELS[k].title} color={p.textMuted} />) : <Txt faint size={Type.tiny}>No permissions</Txt>}
                  </View>
                </Card>
              ),
            )}
          {adding ? (
            <AddStaff onDone={(a) => { if (a) replace(a); setAdding(false); }} />
          ) : (
            <Button label="Add moderator" icon={ShieldPlus} variant="primary" onPress={() => setAdding(true)} />
          )}
        </>
      )}
    </View>
  );
}

/** Admins: the list, create a new one, or find a student / moderator and make them an admin. */
function Admins({ admins, onChange }: { admins: Account[]; onChange: (a: Account, demoted?: boolean) => void }) {
  const app = useApp();
  const p = app.palette;
  const [mode, setMode] = useState<null | 'promote' | 'create'>(null);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<{ users: Account[]; total: number } | null>(null);
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');

  // Search as the admin types (and list the newest students when the box is empty).
  useEffect(() => {
    if (mode !== 'promote') return;
    let alive = true;
    const t = setTimeout(() => {
      setSearching(true);
      adm<{ users: Account[]; total: number }>('admins.search', { q })
        .then((d) => alive && (setFound(d), setError('')))
        .catch((e) => alive && setError((e as Error).message))
        .finally(() => alive && setSearching(false));
    }, q ? 300 : 0);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [q, mode]);

  const promote = async (u: Account) => {
    if (!(await confirm('Make this person an admin?', `${u.name || u.email}\n${tt('An admin can do everything: students, prices, content, moderators and other admins.')}`, 'Make admin'))) return;
    setBusy(u.id);
    setError('');
    try {
      const d = await adm<{ admin: Account }>('admins.promote', { id: u.id });
      onChange(d.admin);
      setFound((f) => (f ? { users: f.users.filter((x) => x.id !== u.id), total: f.total - 1 } : f));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const demote = async (a: Account) => {
    if (!(await confirm('Remove this admin?', `${a.name || a.email}\n${tt('They become a normal student again.')}`, 'Remove', true))) return;
    setBusy(a.id);
    setError('');
    try {
      const d = await adm<{ user: Account }>('admins.demote', { id: a.id });
      onChange(d.user, true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={{ gap: 10 }}>
      <Card style={{ padding: 16, gap: 4 }}>
        <Txt weight="semibold">Admins</Txt>
        <Txt muted size={Type.small} style={{ lineHeight: 20 }}>
          An admin can do everything. Create an account for a new admin, or find a student by name or email and make them an admin.
        </Txt>
      </Card>

      {admins.map((a) => (
        <Card key={a.id} style={{ padding: 14, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={[styles.avatar, { backgroundColor: p.primarySoft }]}>
            <Icon as={Crown} size={16} color={p.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Txt weight="semibold" numberOfLines={1}>{a.name || a.email}</Txt>
            <Txt muted size={Type.tiny} numberOfLines={1} selectable>{a.email}</Txt>
          </View>
          {a.id === app.account?.id ? <Tag label="You" color={p.primary} /> : null}
          {a.promoted && a.id !== app.account?.id ? (
            <Pressable disabled={busy === a.id} onPress={() => void demote(a)} hitSlop={8} accessibilityLabel={tt('Remove this admin?')}>
              {busy === a.id ? <ActivityIndicator size="small" color={p.primary} /> : <Icon as={Trash2} size={17} color={Brand.danger} />}
            </Pressable>
          ) : !a.promoted ? (
            <Tag label="Owner" color={p.textMuted} />
          ) : null}
        </Card>
      ))}

      {mode === null ? (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Button label="Make a student admin" icon={Crown} variant="primary" style={{ flex: 1 }} onPress={() => setMode('promote')} />
          <Button label="Add admin by email" icon={UserPlus} variant="outline" style={{ flex: 1 }} onPress={() => setMode('create')} />
        </View>
      ) : null}

      {mode === 'promote' ? (
        <Card style={{ padding: 14, gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Txt weight="semibold" style={{ flex: 1 }}>Find a student</Txt>
            <Pressable hitSlop={8} onPress={() => { setMode(null); setQ(''); setFound(null); }}>
              <Icon as={X} size={18} color={p.textMuted} />
            </Pressable>
          </View>
          <View style={[styles.search, { borderColor: p.border, backgroundColor: p.surface }]}>
            {searching ? <ActivityIndicator size="small" color={p.primary} /> : <Icon as={Search} size={16} color={p.textMuted} />}
            <TextInput
              value={q}
              onChangeText={setQ}
              autoFocus
              autoCapitalize="none"
              autoCorrect={false}
              placeholder={tt('Search by name or email')}
              placeholderTextColor={p.textFaint}
              style={[styles.searchInput, { color: p.text, fontFamily: Font.regular }]}
            />
          </View>
          {error ? <Txt size={Type.small} color="#E5484D">{error}</Txt> : null}
          {!found ? (
            <ActivityIndicator color={p.primary} />
          ) : found.users.length === 0 ? (
            <Txt faint size={Type.small} style={{ textAlign: 'center', paddingVertical: 10 }}>No one matches this search.</Txt>
          ) : (
            <View style={{ opacity: searching ? 0.45 : 1 }}>
              {found.users.map((u) => (
                <View key={u.id} style={[styles.person, { borderColor: p.border }]}>
                  <View style={{ flex: 1 }}>
                    <Txt weight="medium" numberOfLines={1}>{u.name || u.email}</Txt>
                    <Txt muted size={Type.tiny} numberOfLines={1} selectable>{u.email}</Txt>
                  </View>
                  {u.kind === 'staff' ? <Tag label="Moderator" color={p.primary} /> : null}
                  {u.blocked ? <Tag label="Suspended" color={Brand.danger} /> : null}
                  <Pressable disabled={busy === u.id || u.blocked} onPress={() => void promote(u)} style={[styles.promote, { backgroundColor: u.blocked ? p.surfaceAlt : p.ink, opacity: busy === u.id ? 0.6 : 1 }]}>
                    {busy === u.id ? <ActivityIndicator size="small" color={p.onInk} /> : <Icon as={Crown} size={13} color={u.blocked ? p.textFaint : p.onInk} />}
                    <Txt weight="semibold" size={Type.tiny} color={u.blocked ? p.textFaint : p.onInk}>Make admin</Txt>
                  </Pressable>
                </View>
              ))}
              {found.total > found.users.length ? (
                <Txt faint size={Type.tiny} style={{ textAlign: 'center' }}>{tt('Showing the first')} {found.users.length} / {found.total}. {tt('Type more of the name or email to narrow it.')}</Txt>
              ) : null}
            </View>
          )}
        </Card>
      ) : null}

      {mode === 'create' ? <AddAdmin onDone={(a) => { if (a) onChange(a); setMode(null); }} /> : null}
    </View>
  );
}

/**
 * Add an admin by email. The form asks the server whether the email already has an account:
 * - an account that exists (student or moderator): it is made an admin at once, no password to make;
 * - no account yet: the name and a password are asked, and the account is created.
 */
function AddAdmin({ onDone }: { onDone: (a: Account | null) => void }) {
  const { palette: p } = useApp();
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState(strongPassword);
  const [look, setLook] = useState<{ email: string; state: 'none' | 'user' | 'admin' | 'invalid'; user: Account | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState<Account | null>(null);

  const clean = email.trim().toLowerCase();
  const looking = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean) && look?.email !== clean;
  useEffect(() => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return;
    let alive = true;
    const t = setTimeout(() => {
      adm<{ state: 'none' | 'user' | 'admin' | 'invalid'; user: Account | null }>('admins.lookup', { email: clean })
        .then((d) => alive && setLook({ email: clean, ...d }))
        .catch((e) => alive && setError((e as Error).message));
    }, 400);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [clean]);

  const state = look && look.email === clean ? look.state : null;
  const run = async (action: 'admins.promote' | 'admins.create', params: Record<string, unknown>) => {
    setBusy(true);
    setError('');
    try {
      const d = await adm<{ admin: Account }>(action, params);
      if (action === 'admins.create' && state === 'none') setCreated(d.admin);
      else onDone(d.admin);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (created)
    return (
      <Card style={{ padding: 16, gap: 8 }}>
        <Txt weight="semibold" color={Brand.success}>Admin added</Txt>
        <Txt muted size={Type.small}>Send these sign-in details to the new admin. They can change the password from their profile.</Txt>
        <Txt selectable size={Type.small}>{tt('Email')}: {created.email}</Txt>
        <Txt selectable size={Type.small}>{tt('Password')}: {password}</Txt>
        <Button label="Done" icon={Check} variant="primary" onPress={() => onDone(created)} />
      </Card>
    );

  return (
    <Card style={{ padding: 16, gap: 12 }}>
      <Txt weight="semibold">Add an admin by email</Txt>
      <Field label="Email" value={email} onChangeText={(v) => { setEmail(v); setError(''); }} keyboardType="email-address" autoCapitalize="none" placeholder="name@example.com" />
      {looking ? <ActivityIndicator color={p.primary} /> : null}

      {/* This person already has an account: just make them an admin (nothing to type). */}
      {state === 'user' && look?.user ? (
        <>
          <View style={[styles.person, { borderColor: p.border, borderBottomWidth: 0 }]}>
            <View style={[styles.avatar, { backgroundColor: p.primarySoft }]}>
              <Icon as={UserCog} size={16} color={p.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Txt weight="semibold" numberOfLines={1}>{look.user.name || look.user.email}</Txt>
              <Txt muted size={Type.tiny} numberOfLines={1}>{look.user.kind === 'staff' ? tt('Moderator') : tt('Student')}</Txt>
            </View>
          </View>
          {error ? <Txt size={Type.small} color="#E5484D">{error}</Txt> : null}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button label="Cancel" icon={X} variant="outline" style={{ flex: 1 }} onPress={() => onDone(null)} />
            <Button label={busy ? 'Adding…' : 'Make admin'} icon={Crown} variant="primary" style={{ flex: 1 }} disabled={busy} onPress={() => run('admins.promote', { id: look.user!.id })} />
          </View>
        </>
      ) : null}

      {/* Already an admin: nothing to do, and no complaint. */}
      {state === 'admin' ? (
        <>
          <Txt size={Type.small} color={Brand.success}>✓ {tt('Already an admin')}</Txt>
          <Button label="Done" icon={Check} variant="primary" onPress={() => onDone(null)} />
        </>
      ) : null}

      {/* No account yet: a name and a password make one. */}
      {state === 'none' ? (
        <>
          <Txt muted size={Type.small}>No account with this email yet. Create it here.</Txt>
          <Field label="Full name" value={name} onChangeText={setName} autoCapitalize="words" />
          <View>
            <Field label="Password" value={password} onChangeText={setPassword} />
            <Pressable onPress={() => setPassword(strongPassword())} hitSlop={8} style={styles.gen} accessibilityLabel={tt('New password')}>
              <Icon as={KeyRound} size={17} />
            </Pressable>
          </View>
          {error ? <Txt size={Type.small} color="#E5484D">{error}</Txt> : null}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button label="Cancel" icon={X} variant="outline" style={{ flex: 1 }} onPress={() => onDone(null)} />
            <Button label={busy ? 'Adding…' : 'Create admin'} icon={UserPlus} variant="primary" style={{ flex: 1 }} disabled={busy || name.trim().length < 2 || password.length < 8} onPress={() => run('admins.create', { name, email: clean, password })} />
          </View>
        </>
      ) : null}

      {state === null && !looking ? (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Button label="Cancel" icon={X} variant="outline" style={{ flex: 1 }} onPress={() => onDone(null)} />
        </View>
      ) : null}
      {state === null && error ? <Txt size={Type.small} color="#E5484D">{error}</Txt> : null}
    </Card>
  );
}

function PermPicker({ value, onChange }: { value: Perm[]; onChange: (v: Perm[]) => void }) {
  const { palette: p } = useApp();
  return (
    <View style={{ gap: 8 }}>
      {ALL.map((k) => {
        const on = value.includes(k);
        return (
          <Pressable key={k} onPress={() => onChange(on ? value.filter((x) => x !== k) : [...value, k])} style={[styles.perm, { borderColor: on ? p.primary : p.border, backgroundColor: on ? p.primarySoft : 'transparent' }]}>
            <View style={[styles.box, { borderColor: on ? p.primary : p.border, backgroundColor: on ? p.primary : 'transparent' }]}>{on ? <Icon as={Check} size={12} color="#fff" stroke={2.6} /> : null}</View>
            <View style={{ flex: 1 }}>
              <Txt weight="medium" size={Type.small}>{PERM_LABELS[k].title}</Txt>
              <Txt faint size={Type.tiny}>{PERM_LABELS[k].text}</Txt>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

function AddStaff({ onDone }: { onDone: (a: Account | null) => void }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState(strongPassword);
  const [perms, setPerms] = useState<Perm[]>(['requests']);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState<Account | null>(null);

  if (created)
    return (
      <Card style={{ padding: 16, gap: 8 }}>
        <Txt weight="semibold" color={Brand.success}>Moderator added</Txt>
        <Txt muted size={Type.small}>Send these sign-in details to the moderator. They can change the password from their profile.</Txt>
        <Txt selectable size={Type.small}>{tt('Email')}: {created.email}</Txt>
        <Txt selectable size={Type.small}>{tt('Password')}: {password}</Txt>
        <Button label="Done" icon={Check} variant="primary" onPress={() => onDone(created)} />
      </Card>
    );

  return (
    <Card style={{ padding: 16, gap: 12 }}>
      <Txt weight="semibold">New moderator</Txt>
      <Field label="Full name" value={name} onChangeText={setName} autoCapitalize="words" />
      <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" placeholder="name@example.com" />
      <View>
        <Field label="Password" value={password} onChangeText={setPassword} />
        <Pressable onPress={() => setPassword(strongPassword())} hitSlop={8} style={styles.gen} accessibilityLabel={tt('New password')}>
          <Icon as={KeyRound} size={17} />
        </Pressable>
      </View>
      <Txt weight="medium" size={Type.tiny} muted style={{ marginStart: 4 }}>Permissions</Txt>
      <PermPicker value={perms} onChange={setPerms} />
      {error ? <Txt size={Type.small} color="#E5484D">{error}</Txt> : null}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button label="Cancel" icon={X} variant="outline" style={{ flex: 1 }} onPress={() => onDone(null)} />
        <Button
          label={busy ? 'Adding…' : 'Add'}
          icon={ShieldPlus}
          variant="primary"
          style={{ flex: 1 }}
          disabled={busy || name.trim().length < 2 || !email.includes('@') || password.length < 8}
          onPress={async () => {
            setBusy(true);
            setError('');
            try {
              const d = await adm<{ staff: Account }>('staff.create', { name, email, password, perms });
              setCreated(d.staff);
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        />
      </View>
    </Card>
  );
}

function EditStaff({ staff, onDone }: { staff: Account; onDone: (a: Account | null) => void }) {
  const [perms, setPerms] = useState<Perm[]>(staff.perms);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (action: string, params: Record<string, unknown>) => {
    setBusy(true);
    setError('');
    try {
      const d = await adm<{ staff: Account }>(action, { id: staff.id, ...params });
      onDone(d.staff);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <Card style={{ padding: 16, gap: 12 }}>
      <View>
        <Txt weight="semibold">{staff.name}</Txt>
        <Txt muted size={Type.tiny} selectable>{staff.email}</Txt>
      </View>
      <PermPicker value={perms} onChange={setPerms} />
      <Field label="New password (optional)" value={password} onChangeText={setPassword} placeholder={tt('Leave empty to keep it')} />
      {error ? <Txt size={Type.small} color="#E5484D">{error}</Txt> : null}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button label="Cancel" variant="outline" style={{ flex: 1 }} onPress={() => onDone(null)} />
        <Button label={busy ? 'Saving…' : 'Save'} icon={Check} variant="primary" style={{ flex: 1 }} disabled={busy} onPress={() => run('staff.update', { perms, password: password || undefined })} />
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button
          label={staff.blocked ? 'Unsuspend' : 'Suspend'}
          variant="outline"
          style={{ flex: 1 }}
          disabled={busy}
          onPress={async () => {
            if (await confirm(staff.blocked ? 'Unsuspend this moderator?' : 'Suspend this moderator?', staff.name)) void run('staff.update', { blocked: !staff.blocked });
          }}
        />
        <Button
          label="Remove"
          icon={Trash2}
          variant="danger"
          style={{ flex: 1 }}
          disabled={busy}
          onPress={async () => {
            if (await confirm('Remove this moderator?', 'Their account loses all permissions and is suspended.', 'Remove', true)) void run('staff.remove', {});
          }}
        />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  perm: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 16, borderWidth: 1.5 },
  box: { width: 20, height: 20, borderRadius: 6, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  gen: { position: 'absolute', end: 16, bottom: 13 },
  avatar: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 14, paddingHorizontal: 12 },
  searchInput: { flex: 1, paddingVertical: 11, fontSize: 14 },
  person: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  promote: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 11, paddingVertical: 7, borderRadius: 999 },
});
