import React, { useEffect, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { Text } from '../../components/T';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius, spacing } from '../../constants/theme';
import { EmptyState, Notice, OfflineBanner } from '../../components/ui';
import { api } from '../../api/endpoints';
import { formatDateTime } from '../../utils/format';
import type { ServiceMessage } from '../../types';
import type { MainScreen } from '../../navigation/types';

/** In-app messages are not connected yet (the server stores none), so this screen only says so and shows any old messages. */
export function ChatScreen({ route, navigation }: MainScreen<'Chat'>) {
  const { id, publicId } = route.params;
  const [msgs, setMsgs] = useState<ServiceMessage[]>([]);

  useEffect(() => {
    navigation.setOptions({ title: `Messages · ${publicId}` });
    api.messages(id).then(setMsgs).catch(() => undefined);
  }, [id, navigation, publicId]);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }} edges={['left', 'right', 'bottom']}>
      <OfflineBanner />
      <View style={{ padding: spacing.md }}>
        <Notice tone="info" text="In-app messages are not available yet. Please call the mechanic directly." />
      </View>
      <FlatList
        data={msgs}
        keyExtractor={(m) => m.id}
        contentContainerStyle={{ padding: spacing.md }}
        ListEmptyComponent={<EmptyState icon="message-text" title="No messages yet" />}
        renderItem={({ item }) => {
          const mine = item.senderType.startsWith('DRIVER');
          return (
            <View style={[st.bubble, mine ? st.mine : st.theirs]}>
              <Text style={{ color: mine ? colors.onPrimary : colors.text, fontSize: 16 }}>{item.body}</Text>
              <Text style={{ color: mine ? 'rgba(255,255,255,0.85)' : colors.textMuted, fontSize: 12, marginTop: 4 }}>{formatDateTime(item.createdAt)}</Text>
            </View>
          );
        }}
      />
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  bubble: { maxWidth: '82%', padding: spacing.md, borderRadius: radius.lg, marginBottom: spacing.sm },
  mine: { alignSelf: 'flex-end', backgroundColor: colors.primary },
  theirs: { alignSelf: 'flex-start', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
});
