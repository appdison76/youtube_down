import React, { useState } from 'react';
import { View, Text, FlatList, TouchableOpacity, Alert, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Artwork from './Artwork';
import BottomSheet from './BottomSheet';
import NameSheet from './NameSheet';
import { IconButton, PillButton } from './ui';
import { C } from '../theme';
import { AUTO_LISTS, autoList } from '../services/autoLists';
import { refreshLibrary } from '../services/musicLibrary';
import { createPlaylist, deletePlaylist, updatePlaylist } from '../services/playlistService';
import { noteUse } from '../services/usage';

/** 「내 음악」의 재생목록 탭: 저절로 모이는 목록과 내가 만든 목록. groups = [{ id, name, songs }] */
export default function Playlists({ songs, groups, searching, empty, onOpen, onOpenAuto, onImport, t }) {
  const [menu, setMenu] = useState(null); // ⋮ 를 누른 목록
  const [naming, setNaming] = useState(null); // 이름을 적는 중인 목록. 새로 만들 때는 {}

  const change = async (work, failed) => {
    try {
      await work();
      await refreshLibrary();
    } catch (error) {
      console.error('[Playlists]', error);
      Alert.alert(t.error, failed);
    }
  };
  const save = (name) => (naming.id
    ? change(() => updatePlaylist(naming.id, name), t.playlistGroupRenameError)
    : change(async () => { await createPlaylist(name); noteUse('playlist'); }, t.playlistGroupCreateError));
  const askDelete = (list) => Alert.alert(t.deletePlaylistTitle, `${list.name}\n\n${t.deletePlaylistHint}`, [
    { text: t.cancel, style: 'cancel' },
    { text: t.delete, style: 'destructive', onPress: () => change(() => deletePlaylist(list.id), t.playlistGroupDeleteError) },
  ]);

  const header = searching ? null : (
    <>
      <Text style={styles.label}>{t.autoLists}</Text>
      <View style={styles.cards}>
        {AUTO_LISTS.map(({ id, icon, color }) => (
          <TouchableOpacity key={id} style={styles.card} onPress={() => onOpenAuto(id)} activeOpacity={0.8} accessibilityRole="button">
            <View style={[styles.icon, { backgroundColor: color }]}><Ionicons name={icon} size={23} color="#fff" /></View>
            <Text style={styles.name} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{t[id]}</Text>
            <Text style={styles.count}>{t.songCount.replace('{n}', autoList(id, songs).length)}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <Text style={styles.label}>{t.myLists}</Text>
      <TouchableOpacity style={styles.row} onPress={() => setNaming({})} activeOpacity={0.7} accessibilityRole="button">
        <View style={styles.plus}><Ionicons name="add" size={26} color={C.accent} /></View>
        <Text style={styles.name}>{t.newPlaylist}</Text>
      </TouchableOpacity>
      {groups.length ? (
        <TouchableOpacity style={styles.row} onPress={onImport} activeOpacity={0.7} accessibilityRole="button">
          <View style={styles.plus}><Ionicons name="download-outline" size={23} color={C.accent} /></View>
          <Text style={styles.name}>{t.importTitle}</Text>
        </TouchableOpacity>
      ) : (
        <View style={styles.importCard}>
          <Text style={styles.name}>{t.importTitle}</Text>
          <Text style={styles.importHint}>{t.importHint}</Text>
          <PillButton small primary icon="download-outline" title={t.importButton} onPress={onImport} />
        </View>
      )}
    </>
  );

  const item = (icon, label, onPress, color = C.text) => (
    <TouchableOpacity style={styles.item} onPress={onPress} accessibilityRole="button">
      <Ionicons name={icon} size={22} color={color} />
      <Text style={[styles.itemText, { color }]}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <>
      <FlatList
        data={groups}
        keyExtractor={(g) => g.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.list}
        ListHeaderComponent={header}
        ListEmptyComponent={searching ? empty : null}
        renderItem={({ item: g }) => (
          <View style={styles.row}>
            <TouchableOpacity style={styles.open} onPress={() => onOpen(g)} activeOpacity={0.7} accessibilityRole="button">
              <Artwork uri={g.songs[0]?.art} zoom={g.songs[0]?.artZoom} size={50} />
              <View style={styles.text}>
                <Text style={styles.name} numberOfLines={1}>{g.name}</Text>
                <Text style={styles.count}>{t.songCount.replace('{n}', g.songs.length)}</Text>
              </View>
            </TouchableOpacity>
            <IconButton icon="ellipsis-vertical" size={18} color={C.sub} label={`${g.name} ${t.more}`} onPress={() => setMenu(g)} />
          </View>
        )}
      />
      <BottomSheet visible={!!menu} onClose={() => setMenu(null)} closeLabel={t.close}>
        <Text style={styles.title} numberOfLines={1}>{menu?.name}</Text>
        {item('create-outline', t.renamePlaylist, () => { setNaming(menu); setMenu(null); })}
        {item('trash-outline', t.delete, () => { askDelete(menu); setMenu(null); }, C.danger)}
      </BottomSheet>
      <NameSheet visible={!!naming} title={naming?.id ? t.renamePlaylist : t.newPlaylist} initial={naming?.name} placeholder={t.newPlaylistName} t={t} onSave={save} onClose={() => setNaming(null)} />
    </>
  );
}

const styles = StyleSheet.create({
  list: { paddingBottom: 24 },
  label: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 10, fontSize: 13, color: C.sub },
  cards: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12, paddingHorizontal: 20, paddingBottom: 20 },
  card: { width: '48.3%', padding: 15, borderWidth: 1, borderColor: C.line, borderRadius: 18, backgroundColor: C.card },
  importCard: { marginHorizontal: 20, marginTop: 8, padding: 18, borderWidth: 1, borderColor: C.line, borderRadius: 18, backgroundColor: C.card },
  importHint: { marginTop: 4, marginBottom: 14, fontSize: 14, lineHeight: 20, color: C.sub },
  icon: { width: 42, height: 42, marginBottom: 12, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: 15, fontWeight: '700', color: C.text },
  count: { marginTop: 3, fontSize: 13, color: C.sub },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 66, paddingLeft: 20, paddingRight: 6 },
  open: { flex: 1, flexDirection: 'row', alignItems: 'center', minHeight: 66 },
  text: { flex: 1, marginLeft: 14 },
  plus: { width: 50, height: 50, marginRight: 14, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: C.cardAlt },
  title: { paddingHorizontal: 22, paddingBottom: 10, fontSize: 18, fontWeight: '700', color: C.text },
  item: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 50, paddingHorizontal: 22 },
  itemText: { fontSize: 16 },
});
