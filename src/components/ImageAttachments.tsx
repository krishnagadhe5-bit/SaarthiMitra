import React, { useState } from 'react';
import { Image, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { Text } from './T';
import { colors, font, radius, spacing } from '../constants/theme';
import { Button, Icon } from './ui';
import { useApp } from '../context/AppContext';
import { pickFromGallery, takePhoto, type PickedImage } from '../services/upload';

/**
 * Photo picker: optional, up to `max` photos. Camera and Gallery buttons, small thumbnails with a remove
 * button on each, a running count, and an optional short note for the selected photo.
 */
export function ImageAttachments({ images, onChange, max = 5, label }: { images: PickedImage[]; onChange: (imgs: PickedImage[]) => void; max?: number; label: string }) {
  const { tx } = useApp();
  const [noteFor, setNoteFor] = useState<number | null>(null);
  const canAdd = images.length < max;
  const add = (list: PickedImage[]) => onChange([...images, ...list].slice(0, max));
  const selected = noteFor != null && images[noteFor] ? noteFor : null;

  return (
    <View style={{ marginBottom: spacing.lg }}>
      <View style={st.head}>
        <Text style={st.label}>{label}</Text>
        <Text style={st.count}>{images.length}/{max}</Text>
      </View>
      <Text style={st.hint}>Optional · up to 5 photos</Text>

      <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm }}>
        <Button small title="Camera" icon="camera" variant="secondary" disabled={!canAdd} style={{ flex: 1 }} onPress={async () => {
          const p = await takePhoto();
          if (p) add([p]);
        }} />
        <Button small title="Gallery" icon="image" variant="secondary" disabled={!canAdd} style={{ flex: 1 }} onPress={async () => add(await pickFromGallery(true, max - images.length))} />
      </View>

      {images.length ? (
        <View style={st.thumbs}>
          {images.map((img, i) => (
            <View key={`${img.uri}-${i}`} style={st.thumbWrap}>
              <Pressable onPress={() => setNoteFor(selected === i ? null : i)} accessibilityRole="button" accessibilityLabel={`Photo ${i + 1}`}>
                <Image source={{ uri: img.uri }} style={[st.thumb, selected === i && { borderColor: colors.primary }]} />
              </Pressable>
              <Pressable accessibilityLabel={`Remove photo ${i + 1}`} hitSlop={8} onPress={() => { onChange(images.filter((_, j) => j !== i)); setNoteFor(null); }} style={st.remove}>
                <Icon name="close" size={14} color={colors.textInverse} />
              </Pressable>
            </View>
          ))}
        </View>
      ) : null}

      {selected != null ? (
        <TextInput
          placeholder={tx('Short note (optional)')}
          placeholderTextColor={colors.textMuted}
          value={images[selected].description || ''}
          maxLength={300}
          onChangeText={(t) => onChange(images.map((x, j) => (j === selected ? { ...x, description: t } : x)))}
          style={st.note}
        />
      ) : images.length ? <Text style={st.hint}>Tap a photo to add a note</Text> : null}
    </View>
  );
}

const st = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  label: { fontSize: font.body, fontWeight: '700', color: colors.text },
  count: { fontSize: font.small, fontWeight: '800', color: colors.primary },
  hint: { fontSize: 13, color: colors.textMuted, marginTop: 2 },
  thumbs: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.md },
  thumbWrap: { width: 68, height: 68 },
  thumb: { width: 68, height: 68, borderRadius: radius.sm, backgroundColor: colors.neutralSoft, borderWidth: 2, borderColor: colors.border },
  remove: { position: 'absolute', top: -6, right: -6, width: 22, height: 22, borderRadius: 11, backgroundColor: colors.text, alignItems: 'center', justifyContent: 'center' },
  note: { minHeight: 44, marginTop: spacing.sm, paddingHorizontal: spacing.md, fontSize: font.small, color: colors.text, backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.border, borderRadius: radius.md },
});
