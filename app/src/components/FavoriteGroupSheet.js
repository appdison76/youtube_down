import React, { useEffect, useRef, useState } from 'react';
import { View, Text, Modal, Pressable, TouchableOpacity, TextInput, ScrollView, KeyboardAvoidingView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { C } from '../theme';
import { PillButton } from './ui';
import { useLanguage } from '../contexts/LanguageContext';
import { translations } from '../locales/translations';
import { addFavorite, assignPinToFavorite, createPin, getPins } from '../services/database';
import { noteUse } from '../services/usage';

let openSheet = null;

/**
 * 어느 그룹에 넣을지 물어본 뒤 찜한다.
 * 찜했으면 true, 그냥 닫았으면 false 를 돌려준다. 저장에 실패하면 오류를 던진다.
 */
export const addFavoriteWithGroup = (video) => {
  if (openSheet) return openSheet(video);
  return addFavorite(video).then(() => {
    noteUse('fav');
    return true;
  });
};

/** 앱 맨 위에 한 번만 놓는다 */
export default function FavoriteGroupSheet() {
  const insets = useSafeAreaInsets();
  const { currentLanguage } = useLanguage();
  const t = translations[currentLanguage] || translations.ko;
  const [video, setVideo] = useState(null);
  const [groups, setGroups] = useState([]);
  const [selected, setSelected] = useState([]);
  const [newName, setNewName] = useState(null); // null 이면 입력칸을 숨긴다
  const request = useRef(null);
  const saving = useRef(false);

  useEffect(() => {
    openSheet = async (item) => {
      const list = await getPins();
      request.current?.resolve(false);
      return new Promise((resolve, reject) => {
        request.current = { resolve, reject };
        saving.current = false;
        setGroups(list);
        setSelected([]);
        setNewName(null);
        setVideo(item);
      });
    };
    return () => { openSheet = null; };
  }, []);

  const finish = (how, value) => {
    const r = request.current;
    request.current = null;
    setVideo(null);
    r?.[how](value);
  };

  // 새 그룹을 만들고 고른 상태로 둔다. 같은 이름이 있으면 그 그룹을 고른다
  const makeGroup = async () => {
    const name = (newName || '').trim();
    if (!name) return selected;
    const same = groups.find((g) => g.pin_name.trim().toLowerCase() === name.toLowerCase());
    const id = same ? same.pin_id : await createPin(name);
    const next = selected.includes(id) ? selected : [...selected, id];
    if (!same) setGroups((prev) => [{ pin_id: id, pin_name: name }, ...prev]);
    setSelected(next);
    setNewName(null);
    return next;
  };

  const save = async (withGroup) => {
    if (saving.current) return;
    saving.current = true;
    try {
      const ids = withGroup ? await makeGroup() : [];
      await addFavorite(video);
      noteUse('fav');
      await assignPinToFavorite(video.id, ids.map((id) => ({ pin_id: id })));
      finish('resolve', true);
    } catch (error) {
      finish('reject', error);
    }
  };

  const toggle = (id) => setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  const close = () => finish('resolve', false);

  return (
    <Modal visible={!!video} transparent statusBarTranslucent navigationBarTranslucent animationType="slide" onRequestClose={close}>
      <KeyboardAvoidingView behavior="padding" style={styles.back}>
        <Pressable style={styles.fill} onPress={close} accessibilityLabel={t.cancel} />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}>
          <Text style={styles.title}>{t.groupAsk}</Text>
          <Text style={styles.song} numberOfLines={1}>{video?.title}</Text>

          <ScrollView style={styles.list} keyboardShouldPersistTaps="handled">
            {groups.map((g) => {
              const on = selected.includes(g.pin_id);
              return (
                <TouchableOpacity key={g.pin_id} style={styles.row} onPress={() => toggle(g.pin_id)} accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
                  <Ionicons name={on ? 'folder' : 'folder-outline'} size={21} color={C.accent} />
                  <Text style={[styles.name, on && styles.nameOn]} numberOfLines={1}>{g.pin_name}</Text>
                  {on ? <Ionicons name="checkmark-circle" size={22} color={C.accent} /> : null}
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {newName === null ? (
            <TouchableOpacity style={styles.row} onPress={() => setNewName('')} accessibilityRole="button">
              <Ionicons name="add" size={22} color={C.sub} />
              <Text style={[styles.name, { color: C.sub }]}>{t.newGroup}</Text>
            </TouchableOpacity>
          ) : (
            <View style={styles.inputRow}>
              <TextInput
                style={styles.input}
                value={newName}
                onChangeText={setNewName}
                placeholder={t.newBookmarkGroupName}
                placeholderTextColor={C.sub}
                maxLength={40}
                autoFocus
                returnKeyType="done"
                onSubmitEditing={() => makeGroup().catch((e) => finish('reject', e))}
              />
            </View>
          )}

          <View style={styles.buttons}>
            <PillButton small title={t.saveNoGroup} style={styles.button} onPress={() => save(false)} />
            <PillButton small primary title={t.saveFavorite} style={styles.button} onPress={() => save(true)} />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  back: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: { paddingHorizontal: 20, paddingTop: 20, borderTopLeftRadius: 24, borderTopRightRadius: 24, borderWidth: 1, borderBottomWidth: 0, borderColor: C.line, backgroundColor: C.card },
  title: { fontSize: 18, fontWeight: '700', color: C.text },
  song: { marginTop: 4, marginBottom: 8, fontSize: 13, color: C.sub },
  list: { maxHeight: 250, flexGrow: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 50, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  name: { flex: 1, fontSize: 16, color: C.text },
  nameOn: { fontWeight: '700', color: C.accent },
  inputRow: { minHeight: 58, justifyContent: 'center' },
  input: { height: 46, paddingHorizontal: 14, borderWidth: 1, borderColor: C.accent, borderRadius: 12, fontSize: 16, color: C.text },
  buttons: { flexDirection: 'row', gap: 10, marginTop: 14 },
  button: { flex: 1 },
});
