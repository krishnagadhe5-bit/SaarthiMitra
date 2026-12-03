import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, StyleSheet, TextInput, View } from 'react-native';
import { Text } from '../../components/T';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius, spacing } from '../../constants/theme';
import { Button, EmptyState, Notice, OfflineBanner } from '../../components/ui';
import { api } from '../../api/endpoints';
import { errorMessage } from '../../api/client';
import { runOrQueue } from '../../services/offlineQueue';
import { formatDateTime } from '../../utils/format';
import type { ServiceMessage } from '../../types';
import type { MainScreen } from '../../navigation/types';

/** Service messages for one request. Messages are saved on the server; provider replies arrive when the provider apps are live. */
export function ChatScreen({ route, navigation }: MainScreen<'Chat'>) {
  const { id, publicId } = route.params;
  const [msgs, setMsgs] = useState<ServiceMessage[]>([]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<FlatList<ServiceMessage>>(null);

  const load = useCallback(async () => {
    try {
      const list = await api.messages(id);
      setMsgs(list);
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [id]);
  useEffect(() => {
    navigation.setOptions({ title: `Messages · ${publicId}` });
    // eslint-disable-next-line react-hooks/set-state-in-effect -- async data load: results are stored after the network call finishes
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, [load, navigation, publicId]);

  const send = async () => {
    const body = text.trim();
    if (!body) return;
    setSending(true);
    try {
      const r = await runOrQueue<ServiceMessage>('Service message', 'POST', `/requests/${id}/messages`, { body });
      setText('');
      if (r.queued) setMsgs((m) => [...m, { id: `local-${Date.now()}`, senderType: 'DRIVER_PENDING', body, createdAt: new Date().toISOString() }]);
      else await load();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSending(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }} edges={['left', 'right', 'bottom']}>
      <OfflineBanner />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }} keyboardVerticalOffset={90}>
        <View style={{ padding: spacing.md }}>
          <Notice tone="info" text="Messages are saved with your request. For urgent help, call the mechanic directly." />
          {error ? <Notice tone="danger" text={error} /> : null}
        </View>
        <FlatList
          ref={listRef}
          data={msgs}
          keyExtractor={(m) => m.id}
          contentContainerStyle={{ padding: spacing.md }}
          onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: false })}
          ListEmptyComponent={<EmptyState icon="message-text" title="No messages yet" />}
          renderItem={({ item }) => {
            const mine = item.senderType.startsWith('DRIVER');
            return (
              <View style={[st.bubble, mine ? st.mine : st.theirs]}>
                <Text style={{ color: mine ? colors.onPrimary : colors.text, fontSize: 16 }}>{item.body}</Text>
                <Text style={{ color: mine ? 'rgba(255,255,255,0.85)' : colors.textMuted, fontSize: 12, marginTop: 4 }}>
                  {formatDateTime(item.createdAt)}{item.senderType === 'DRIVER_PENDING' ? ' · Not sent yet (offline)' : item.senderType === 'SIMULATOR' ? ' · demo reply' : ''}
                </Text>
              </View>
            );
          }}
        />
        <View style={st.composer}>
          <TextInput value={text} onChangeText={setText} placeholder="Type a message" placeholderTextColor={colors.textMuted} style={st.input} multiline maxLength={1000} />
          <Button small title="Send" icon="send" onPress={send} loading={sending} />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  bubble: { maxWidth: '82%', padding: spacing.md, borderRadius: radius.lg, marginBottom: spacing.sm },
  mine: { alignSelf: 'flex-end', backgroundColor: colors.primary },
  theirs: { alignSelf: 'flex-start', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm, padding: spacing.md, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border },
  input: { flex: 1, minHeight: 44, maxHeight: 120, fontSize: 16, color: colors.text, backgroundColor: colors.background, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: 10 },
});
