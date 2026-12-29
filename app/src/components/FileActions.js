import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { C } from '../theme';

/** 저장한 파일의 버튼 줄: 재생, 공유, 다시 저장, 삭제. onDelete 가 없으면 삭제는 나오지 않는다 */
export default function FileActions({ t, onPlay, onShare, onResave, onDelete, style }) {
  const items = [
    { icon: 'play', label: t.play, onPress: onPlay, color: C.accent },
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
