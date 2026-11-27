import { useLocalSearchParams } from 'expo-router';
import { Sparkles } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { AiChat } from '@/components/ai-chat';
import { Icon, TopBar, Txt } from '@/components/ui';
import { Type } from '@/constants/theme';
import { useApp } from '@/store/app-store';

export default function AskAI() {
  const { topicId, q } = useLocalSearchParams<{ topicId: string; q?: string }>();
  const { palette: p } = useApp();
  return (
    <View style={{ flex: 1, backgroundColor: p.bg }}>
      <TopBar
        right={
          <View style={[styles.badge, { backgroundColor: p.surface }]}>
            <Icon as={Sparkles} size={14} color={p.primary} />
            <Txt weight="medium" size={Type.tiny}>AI Study Buddy</Txt>
          </View>
        }
      />
      <AiChat topicId={topicId} q={q} />
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 999 },
});
