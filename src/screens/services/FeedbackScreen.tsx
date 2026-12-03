import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Alert, Text } from '../../components/T';
import { colors, spacing } from '../../constants/theme';
import { Button, ChipSelect, Icon, Input, Screen, Toggle } from '../../components/ui';
import { api } from '../../api/endpoints';
import { errorMessage, isNetworkError } from '../../api/client';
import { enqueue } from '../../services/offlineQueue';
import { REPORT_CATEGORIES } from '../../constants/options';
import type { MainScreen } from '../../navigation/types';

export function FeedbackScreen({ route, navigation }: MainScreen<'Feedback'>) {
  const { id } = route.params;
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState('');
  const [complain, setComplain] = useState(false);
  const [category, setCategory] = useState('POOR_SERVICE');
  const [complaint, setComplaint] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    if (!stars) return Alert.alert('Rating needed', 'Tap the stars to rate the service.');
    if (complain && complaint.trim().length < 5) return Alert.alert('Complaint', 'Please describe the problem.');
    const body = {
      stars,
      comment: comment.trim() || undefined,
      complaint: complain ? { category, description: complaint.trim() } : undefined,
    };
    setSaving(true);
    try {
      await api.feedback(id, body);
      Alert.alert('Thank you', 'Your feedback was submitted.');
      navigation.goBack();
    } catch (e) {
      if (isNetworkError(e)) {
        await enqueue({ label: 'Service rating', method: 'POST', path: `/services/${id}/feedback`, body });
        Alert.alert('Saved on phone', 'No internet. Your rating will be sent automatically when you are online.');
        navigation.goBack();
      } else Alert.alert('Could not submit', errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen edges={['left', 'right', 'bottom']} footer={<Button title="Submit feedback" icon="send" onPress={submit} loading={saving} />}>
      <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text }}>How was the service?</Text>
      <View style={{ flexDirection: 'row', justifyContent: 'center', marginVertical: spacing.lg, gap: spacing.sm }}>
        {[1, 2, 3, 4, 5].map((n) => (
          <Pressable key={n} onPress={() => setStars(n)} accessibilityLabel={`${n} star`} hitSlop={6}>
            <Icon name={n <= stars ? 'star' : 'star-outline'} size={48} color={n <= stars ? colors.secondary : colors.textMuted} />
          </Pressable>
        ))}
      </View>
      <Input label="Comments (optional)" value={comment} onChangeText={setComment} multiline maxLength={1000} style={{ minHeight: 90, textAlignVertical: 'top' }} />
      <Toggle label="I want to file a complaint" value={complain} onChange={setComplain} description="The SaarthiMitra team will review it." />
      {complain ? (
        <>
          <ChipSelect label="Complaint type" options={REPORT_CATEGORIES} value={category} onChange={setCategory} />
          <Input label="Describe the problem" required value={complaint} onChangeText={setComplaint} multiline maxLength={1000} style={{ minHeight: 90, textAlignVertical: 'top' }} />
        </>
      ) : null}
    </Screen>
  );
}
