import React, { useEffect, useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { Alert, Text } from '../../components/T';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Speech from 'expo-speech';
import { colors, radius, spacing } from '../../constants/theme';
import { Button, ChipSelect, Icon, OfflineBanner, Toggle } from '../../components/ui';
import { useApp } from '../../context/AppContext';
import { api } from '../../api/endpoints';
import { speechLocale } from '../../i18n';
import { LANGUAGES } from '../../constants/options';
import { ACTIONS, detectIntent, EXAMPLES, REPLIES, type AssistantAction } from '../../services/assistant';
import { requestTypeLabel, uid } from '../../utils/format';
import type { Lang } from '../../types';
import type { MainScreen } from '../../navigation/types';

interface Msg {
  id: string;
  from: 'me' | 'bot';
  text: string;
  actions?: AssistantAction[];
  requestId?: string;
}

const STATUS_TEXT: Record<Lang, { none: string; prefix: string }> = {
  en: { none: 'You have no active request right now.', prefix: 'Your request' },
  hi: { none: 'अभी आपका कोई चालू अनुरोध नहीं है।', prefix: 'आपका अनुरोध' },
  mr: { none: 'सध्या तुमची कोणतीही चालू विनंती नाही.', prefix: 'तुमची विनंती' },
};

export function AssistantScreen({ navigation }: MainScreen<'Assistant'>) {
  const { lang, setLang, isOnline } = useApp();
  const [msgs, setMsgs] = useState<Msg[]>([{ id: 'w', from: 'bot', text: REPLIES.GREETING[lang] }]);
  const [text, setText] = useState('');
  const [speak, setSpeak] = useState(false);
  const listRef = useRef<FlatList<Msg>>(null);

  useEffect(() => () => {
    Speech.stop().catch(() => {});
  }, []);

  const say = (m: Msg) => {
    setMsgs((x) => [...x, m]);
    if (speak) {
      Speech.stop().catch(() => {});
      Speech.speak(m.text, { language: speechLocale[lang], rate: 0.95 });
    }
  };

  const ask = async (q: string) => {
    const query = q.trim();
    if (!query) return;
    setText('');
    setMsgs((x) => [...x, { id: `${uid()}-me`, from: 'me', text: query }]);
    const intent = detectIntent(query);
    const id = `${uid()}-bot`;
    if (intent === 'STATUS') {
      // Real status from the server – never invented.
      try {
        const { active } = await api.activeRequests();
        if (!active.length) return say({ id, from: 'bot', text: STATUS_TEXT[lang].none });
        const r = active[0];
        const who = r.assignment?.provider ? ` – ${r.assignment.provider.name}` : '';
        const eta = r.assignment?.etaMinutes != null ? `, ETA ${r.assignment.etaMinutes} min` : '';
        return say({ id, from: 'bot', text: `${STATUS_TEXT[lang].prefix} ${r.publicId} (${requestTypeLabel(r.type)}): ${r.statusLabel}${who}${eta}.`, requestId: r.id });
      } catch {
        return say({ id, from: 'bot', text: isOnline ? 'Could not check status right now. Open My Services.' : 'You are offline, so I cannot check the live status. Open My Services to see the last saved status.' });
      }
    }
    say({ id, from: 'bot', text: REPLIES[intent][lang], actions: ACTIONS[intent] });
  };

  const mic = () => Alert.alert(
    'Voice input',
    'Speech-to-text service is not connected in this version. Tap the text box and use the microphone key on your phone keyboard (e.g. Gboard voice typing) to speak in Hindi, Marathi or English.',
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }} edges={['left', 'right', 'bottom']}>
      <OfflineBanner />
      <View style={{ paddingHorizontal: spacing.md, paddingTop: spacing.md }}>
        <ChipSelect options={LANGUAGES} value={lang} onChange={(l: Lang) => setLang(l)} />
        <Toggle label="Read replies aloud" value={speak} onChange={(v) => { setSpeak(v); if (!v) Speech.stop().catch(() => {}); }} />
      </View>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }} keyboardVerticalOffset={90}>
        <FlatList
          ref={listRef}
          data={msgs}
          keyExtractor={(m) => m.id}
          contentContainerStyle={{ padding: spacing.md }}
          onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
          ListFooterComponent={
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: spacing.sm }}>
              {EXAMPLES[lang].map((e) => (
                <Pressable key={e} onPress={() => ask(e)} style={st.example}><Text style={{ color: colors.text, fontWeight: '600' }}>{e}</Text></Pressable>
              ))}
            </View>
          }
          renderItem={({ item }) => (
            <View style={[st.bubble, item.from === 'me' ? st.me : st.bot]}>
              <Text style={{ color: item.from === 'me' ? colors.onPrimary : colors.text, fontSize: 16, lineHeight: 22 }}>{item.text}</Text>
              {item.actions?.map((a) => (
                <Button key={a.label} small title={a.label} variant={a.danger ? 'danger' : 'secondary'} style={{ marginTop: spacing.sm }}
                  onPress={() => navigation.navigate(a.route as never)} />
              ))}
              {item.requestId ? <Button small title="Open request" variant="secondary" style={{ marginTop: spacing.sm }} onPress={() => navigation.navigate('RequestDetail', { id: item.requestId! })} /> : null}
            </View>
          )}
        />
        <View style={st.composer}>
          <Pressable onPress={mic} accessibilityLabel="Voice input" style={st.mic}><Icon name="microphone" size={24} color={colors.primary} /></Pressable>
          <TextInput value={text} onChangeText={setText} placeholder="Ask in English, हिंदी or मराठी" placeholderTextColor={colors.textMuted}
            style={st.input} onSubmitEditing={() => ask(text)} returnKeyType="send" />
          <Button small title="Ask" icon="send" onPress={() => ask(text)} />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  bubble: { maxWidth: '88%', padding: spacing.md, borderRadius: radius.lg, marginBottom: spacing.sm },
  me: { alignSelf: 'flex-end', backgroundColor: colors.primary },
  bot: { alignSelf: 'flex-start', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  example: { borderWidth: 1.5, borderColor: colors.primary, borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 8 },
  composer: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border },
  mic: { width: 44, height: 44, borderRadius: 22, borderWidth: 1.5, borderColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  input: { flex: 1, minHeight: 44, fontSize: 16, color: colors.text, backgroundColor: colors.background, borderRadius: radius.md, paddingHorizontal: spacing.md },
});
