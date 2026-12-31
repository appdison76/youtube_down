import React from 'react';
import { ScrollView, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import BottomSheet from './BottomSheet';
import { C } from '../theme';
import { setTone, TONES, toneKey, useTone } from '../services/tone';

/** 음색 고르기. 들으면서 고를 수 있게 골라도 닫히지 않는다. onOwn = 직접 맞추기를 눌렀을 때 */
export default function ToneSheet({ visible, onClose, onOwn, t }) {
  const { name } = useTone();
  const row = (id, onPress) => {
    const on = id === name;
    return (
      <TouchableOpacity key={id} style={[styles.row, on && styles.on]} onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }}>
        <View style={styles.texts}>
          <Text style={[styles.text, on && { color: C.accent }]}>{t[toneKey(id)]}</Text>
          <Text style={styles.hint}>{t[`${toneKey(id)}Hint`]}</Text>
        </View>
        {on ? <Ionicons name="checkmark" size={22} color={C.accent} /> : null}
        {id === 'own' ? <Ionicons name="chevron-forward" size={20} color={C.sub} /> : null}
      </TouchableOpacity>
    );
  };
  return (
    <BottomSheet visible={visible} onClose={onClose} closeLabel={t.close}>
      <Text style={styles.title}>{t.tone}</Text>
      <ScrollView style={styles.list}>
        {TONES.map((id) => row(id, () => setTone(id)))}
        {row('own', () => { onClose(); onOwn(); })}
      </ScrollView>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  title: { paddingHorizontal: 22, paddingBottom: 8, fontSize: 18, fontWeight: '700', color: C.text },
  list: { flexGrow: 0, flexShrink: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 64, paddingHorizontal: 22, paddingVertical: 8 },
  on: { backgroundColor: C.selected },
  texts: { flex: 1 },
  text: { fontSize: 16, fontWeight: '600', color: C.text },
  hint: { marginTop: 3, fontSize: 13, color: C.sub },
});
