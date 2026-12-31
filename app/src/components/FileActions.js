import React from 'react';
import { View, Text, TouchableOpacity, Alert, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { C } from '../theme';
import { useSamsungMusic, openInSamsungMusic } from '../services/samsungMusic';

/** 저장한 파일의 버튼 줄: 재생, 삼성뮤직, 공유, 다시 저장, 삭제. 음악(audioFile)이 아니거나 삼성뮤직이 없으면 그 버튼은, onDelete 가 없으면 삭제는 나오지 않는다 */
export default function FileActions({ t, audioFile, onPlay, onShare, onResave, onDelete, style }) {
  const hasSamsungMusic = useSamsungMusic();
  const playInSamsungMusic = () => openInSamsungMusic(audioFile).catch((error) => {
    console.error('[FileActions] samsung music', error);
    Alert.alert(t.error, t.cannotPlayFile.replace('{error}', error?.message || t.unknownError));
  });
  const items = [
    { icon: 'play', label: t.play, onPress: onPlay, color: C.accent },
    audioFile && hasSamsungMusic && { icon: 'musical-notes-outline', label: t.samsungMusic, onPress: playInSamsungMusic, color: C.text },
    { icon: 'share-social-outline', label: t.share, onPress: onShare, color: C.text },
    { icon: 'save-outline', label: t.resave, onPress: onResave, color: C.text },
    onDelete && { icon: 'trash-outline', label: t.delete, onPress: onDelete, color: C.danger },
  ].filter(Boolean);
  return (
    <View style={[styles.row, style]}>
      {items.map((it) => (
        <TouchableOpacity key={it.icon} style={styles.button} onPress={it.onPress} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={it.label}>
          <Ionicons name={it.icon} size={19} color={it.color} />
          <Text style={[styles.label, { color: it.color }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{it.label}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 6 },
  button: { flex: 1, minHeight: 50, alignItems: 'center', justifyContent: 'center', gap: 3, paddingHorizontal: 4, borderRadius: 14, backgroundColor: C.cardAlt },
  label: { fontSize: 12, fontWeight: '600' },
});
