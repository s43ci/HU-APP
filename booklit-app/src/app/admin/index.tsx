import { Redirect, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Ads } from '@/components/admin/ads';
import { Seg } from '@/components/admin/common';
import { Masters } from '@/components/admin/masters';
import { Overview } from '@/components/admin/overview';
import { Pricing } from '@/components/admin/pricing';
import { Requests } from '@/components/admin/requests';
import { Staff } from '@/components/admin/staff';
import { Students } from '@/components/admin/students';
import { Subjects } from '@/components/admin/subjects';
import { Universities } from '@/components/admin/universities';
import { Usage } from '@/components/admin/usage';
import { Chip, TopBar, Txt } from '@/components/ui';
import { Type } from '@/constants/theme';
import { t as tt } from '@/i18n';
import { useApp } from '@/store/app-store';

type Tab = 'overview' | 'usage' | 'requests' | 'students' | 'pricing' | 'subjects' | 'masters' | 'ads' | 'universities' | 'staff';
type Group = 'content' | 'students' | 'system';

const GROUP_OF: Record<Tab, Group> = {
  subjects: 'content',
  masters: 'content',
  ads: 'content',
  universities: 'content',
  requests: 'students',
  students: 'students',
  pricing: 'students',
  overview: 'system',
  usage: 'system',
  staff: 'system',
};

/** Admin & moderator dashboard, in three groups. Each section shows only for the permissions this account has. */
export default function AdminDashboard() {
  const app = useApp();
  const p = app.palette;
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<Tab>(params.tab && params.tab in GROUP_OF ? (params.tab as Tab) : 'overview');

  if (!app.isStaff) return <Redirect href="/" />;

  const tabs: { key: Tab; label: string; show: boolean }[] = [
    { key: 'subjects', label: 'Subjects', show: true },
    { key: 'masters', label: 'Master', show: app.can('content') },
    { key: 'ads', label: 'Ads', show: app.can('content') },
    { key: 'universities', label: 'Universities', show: true },
    { key: 'requests', label: 'Requests', show: app.can('requests') },
    { key: 'students', label: 'Students', show: app.can('students') },
    { key: 'pricing', label: 'Prices', show: true },
    { key: 'overview', label: 'Overview', show: true },
    { key: 'usage', label: 'Usage', show: app.can('stats') },
    { key: 'staff', label: 'Moderators', show: app.isAdmin },
  ];
  const group = GROUP_OF[tab];
  const pickGroup = (g: Group) => {
    const first = tabs.find((t) => t.show && GROUP_OF[t.key] === g);
    if (first) setTab(first.key);
  };

  return (
    <View style={{ flex: 1, backgroundColor: p.bg }}>
      <TopBar title="Admin dashboard" />
      <View style={{ paddingHorizontal: 20, gap: 12, width: '100%', maxWidth: Math.min(width, 760), alignSelf: 'center' }}>
        <Txt muted size={Type.tiny}>
          {app.account?.name} · {app.isAdmin ? tt('Admin') : tt('Moderator')}
        </Txt>
        <Seg
          value={group}
          options={[
            { key: 'content', label: tt('Content') },
            { key: 'students', label: tt('Students') },
            { key: 'system', label: tt('System') },
          ]}
          onChange={pickGroup}
        />
      </View>
      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.tabs, { minWidth: '100%', justifyContent: width >= 760 ? 'center' : 'flex-start' }]}>
          {tabs
            .filter((t) => t.show && GROUP_OF[t.key] === group)
            .map((t) => (
              <Chip key={t.key} label={t.label} active={tab === t.key} onPress={() => setTab(t.key)} />
            ))}
        </ScrollView>
      </View>
      <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 4, paddingBottom: insets.bottom + 40, width: '100%', maxWidth: Math.min(width, 760), alignSelf: 'center' }} keyboardShouldPersistTaps="handled">
        {tab === 'overview' ? <Overview go={(t) => setTab(t as Tab)} /> : null}
        {tab === 'usage' ? <Usage /> : null}
        {tab === 'requests' ? <Requests /> : null}
        {tab === 'students' ? <Students /> : null}
        {tab === 'pricing' ? <Pricing /> : null}
        {tab === 'subjects' ? <Subjects /> : null}
        {tab === 'masters' ? <Masters /> : null}
        {tab === 'ads' ? <Ads /> : null}
        {tab === 'universities' ? <Universities /> : null}
        {tab === 'staff' ? <Staff /> : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  tabs: { gap: 8, paddingHorizontal: 20, paddingVertical: 14 },
});
