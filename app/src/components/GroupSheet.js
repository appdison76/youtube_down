import React, { useEffect, useState } from 'react';
import { View, Text, TextInput, ScrollView, TouchableOpacity, Alert, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import BottomSheet from './BottomSheet';
import { PillButton } from './ui';
import { C } from '../theme';

/**
 * 고른 여러 개를 어디에 담을지 묻는 창. 재생목록과 찜 그룹이 함께 쓴다.
 * groups = [{ id, name, count }], onCreate(이름) → 새 번호, onSave(고른 번호들)
 */
export default function GroupSheet({ visible, title, note, groups, newLabel, placeholder, button, t, onCreate, onSave, onClose }) {
  const [chosen, setChosen] = useState([]);
  const [name, setName] = useState(null); // null 이면 입력칸을 숨긴다
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!visible) return;
    setChosen([]);
    setName(groups.length ? null : '');
    setSaving(false);
  }, [visible]);

  const typed = (name || '').trim();
  const toggle = (id) => setChosen((old) => (old.includes(id) ? old.filter((x) => x !== id) : [...old, id]));
  const save = async () => {
    if (saving || (!chosen.length && !typed)) return;
    setSaving(true);
    try {
      const ids = [...chosen];
      if (typed) {
        const same = groups.find((g) => g.name.trim().toLowerCase() === typed.toLowerCase());
        const id = same ? same.id : await onCreate(typed);
        if (!ids.includes(id)) ids.push(id);
      }
      onClose();
      await onSave(ids);
    } catch (error) {
      console.error('[GroupSheet]', error);
      setSaving(false);
      Alert.alert(t.error, t.unknownError);
    }
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} closeLabel={t.close}>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.note}>{note}</Text>
      <ScrollView style={styles.list} keyboardShouldPersistTaps="handled">
        {groups.map((g) => {
          const on = chosen.includes(g.id);
          return (
            <TouchableOpacity key={g.id} style={styles.row} onPress={() => toggle(g.id)} accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
              <Ionicons name={on ? 'folder' : 'folder-outline'} size={21} color={C.accent} />
              <Text style={[styles.name, on && styles.nameOn]} numberOfLines={1}>{g.name}</Text>
              {g.count === undefined ? null : <Text style={styles.count}>{t.songCount.replace('{n}', g.count)}</Text>}
              <Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={23} color={on ? C.accent : C.sub} />
            </TouchableOpacity>
          );
        })}
      </ScrollView>
      {name === null ? (
        <TouchableOpacity style={styles.row} onPress={() => setName('')} accessibilityRole="button">
          <Ionicons name="add" size={22} color={C.sub} />
          <Text style={[styles.name, { color: C.sub }]}>{newLabel}</Text>
        </TouchableOpacity>
      ) : (
        <TextInput style={styles.input} value={name} onChangeText={setName} placeholder={placeholder} placeholderTextColor={C.sub} maxLength={40} autoFocus returnKeyType="done" onSubmitEditing={save} />
      )}
      <PillButton primary title={button} disabled={saving || (!chosen.length && !typed)} style={styles.button} onPress={save} />
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  title: { paddingHorizontal: 22, fontSize: 18, fontWeight: '700', color: C.text },
  note: { marginTop: 4, marginBottom: 6, paddingHorizontal: 22, fontSize: 13, color: C.sub },
  list: { maxHeight: 300, flexGrow: 0, flexShrink: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, marginHorizontal: 22, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  name: { flex: 1, fontSize: 16, color: C.text },
  nameOn: { fontWeight: '700', color: C.accent },
  count: { fontSize: 13, color: C.sub },
  input: { height: 48, marginHorizontal: 22, marginTop: 10, paddingHorizontal: 14, borderWidth: 1, borderColor: C.accent, borderRadius: 12, fontSize: 16, color: C.text },
  button: { marginHorizontal: 22, marginTop: 16, marginBottom: 6 },
});
