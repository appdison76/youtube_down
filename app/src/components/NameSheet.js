import React, { useEffect, useState } from 'react';
import { Text, TextInput, StyleSheet } from 'react-native';
import BottomSheet from './BottomSheet';
import { PillButton } from './ui';
import { C } from '../theme';

/** 재생목록 이름 하나를 적는 창. onSave(이름) */
export default function NameSheet({ visible, title, initial = '', placeholder, t, onSave, onClose }) {
  const [name, setName] = useState(initial);
  useEffect(() => { if (visible) setName(initial); }, [visible, initial]);
  const ready = !!name.trim();
  const save = () => {
    if (!ready) return;
    onClose();
    onSave(name.trim());
  };
  return (
    <BottomSheet visible={visible} onClose={onClose} closeLabel={t.close}>
      <Text style={styles.title}>{title}</Text>
      <TextInput style={styles.input} value={name} onChangeText={setName} placeholder={placeholder} placeholderTextColor={C.sub} maxLength={60} autoFocus returnKeyType="done" onSubmitEditing={save} />
      <PillButton primary title={t.save} disabled={!ready} style={styles.button} onPress={save} />
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  title: { paddingHorizontal: 22, paddingBottom: 14, fontSize: 18, fontWeight: '700', color: C.text },
  input: { height: 52, marginHorizontal: 22, paddingHorizontal: 16, borderWidth: 1, borderColor: C.line, borderRadius: 14, fontSize: 16, color: C.text, backgroundColor: C.cardAlt },
  button: { marginHorizontal: 22, marginTop: 16, marginBottom: 8 },
});
