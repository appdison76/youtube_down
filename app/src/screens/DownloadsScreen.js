import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, TextInput, FlatList, ScrollView, TouchableOpacity, ActivityIndicator, Alert, AppState, Keyboard, Linking, StyleSheet, useWindowDimensions } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import * as IntentLauncher from 'expo-intent-launcher';
import Artwork from '../components/Artwork';
import BottomSheet from '../components/BottomSheet';
import PinManagerModal from '../components/PinManagerModal';
import SongList, { PlayButtons } from '../components/SongList';
import { Screen, AppHeader, IconButton, PillButton } from '../components/ui';
import { C } from '../theme';
import { useLanguage } from '../contexts/LanguageContext';
import { translations } from '../locales/translations';
import MediaStoreModule from '../modules/MediaStoreModule';
import { askPhoneMusic, refreshLibrary, useLibrary } from '../services/musicLibrary';
import { createPlaylist, deletePlaylist, updatePlaylist } from '../services/playlistService';
import { pausePlayer } from '../services/player';
import { noteUse } from '../services/usage';

const SORTS = {
  newest: (a, b) => b.addedAt - a.addedAt,
  oldest: (a, b) => a.addedAt - b.addedAt,
  titleSort: (a, b) => a.title.localeCompare(b.title),
};
const SOURCES = { all: null, inApp: 'app', inPhone: 'phone' };

/** 앨범이나 가수로 묶는다. 이름순, 이름이 없는 묶음은 맨 뒤 */
const groupBy = (songs, field) => {
  const groups = new Map();
  songs.forEach((song) => {
    const id = song[field].toLowerCase();
    if (!groups.has(id)) groups.set(id, { id, name: song[field], songs: [] });
    groups.get(id).songs.push(song);
  });
  return [...groups.values()].sort((a, b) => !a.name - !b.name || a.name.localeCompare(b.name));
};

/** 여러 노래의 그림을 네 칸으로. 넷이 안 되면 첫 그림 하나 */
function Mosaic({ songs, size }) {
  if (songs.length < 4) return <Artwork uri={songs[0]?.art} zoom={songs[0]?.artZoom} size={size} radius={16} />;
  return (
    <View style={[styles.mosaic, { width: size, height: size }]}>
      {songs.slice(0, 4).map((s) => <Artwork key={s.id} uri={s.art} zoom={s.artZoom} size={size / 2} radius={0} />)}
    </View>
  );
}

/** 내 음악: 앱에 저장한 노래와 폰에 있는 노래 */
export default function DownloadsScreen({ navigation }) {
  const { width } = useWindowDimensions();
  const { currentLanguage } = useLanguage();
  const t = translations[currentLanguage] || translations.ko;
  const { ready, songs, videos, playlists, permission } = useLibrary();
  const [tab, setTab] = useState('tabSongs');
  const [source, setSource] = useState('all');
  const [sort, setSort] = useState('newest');
  const [query, setQuery] = useState(null); // null = 찾기 닫힘
  const [choosing, setChoosing] = useState(false);
  const [managing, setManaging] = useState(false);

  // 다른 화면이나 다른 앱에서 노래가 늘거나 지워졌을 수 있다
  useFocusEffect(useCallback(() => {
    refreshLibrary();
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') refreshLibrary(); });
    return () => sub.remove();
  }, []));

  const tabs = ['tabSongs', 'albums', 'artists', 'playlists', videos.length && 'video'].filter(Boolean);
  useEffect(() => {
    if (tab === 'video' && !videos.length) setTab('tabSongs');
  }, [tab, videos.length]);

  const words = (query || '').trim().toLowerCase();
  const shown = useMemo(() => (tab === 'video' ? videos : songs)
    .filter((s) => tab === 'video' || !SOURCES[source] || s.source === SOURCES[source])
    .filter((s) => !words || `${s.title} ${s.artist} ${s.album}`.toLowerCase().includes(words))
    .sort(SORTS[sort]), [tab, songs, videos, source, sort, words]);
  const groups = useMemo(() => {
    if (tab === 'albums') return groupBy(songs.filter((s) => s.album), 'album');
    if (tab === 'artists') return groupBy(songs, 'artist');
    if (tab === 'playlists') {
      const all = [...songs, ...videos];
      return playlists.map((p) => ({ id: p.playlist_id, name: p.playlist_name, songs: all.filter((s) => s.playlist_ids.includes(p.playlist_id)) }));
    }
    return [];
  }, [tab, songs, videos, playlists]);
  const shownGroups = words ? groups.filter((g) => g.name.toLowerCase().includes(words)) : groups;

  const allowPhone = async () => {
    try {
      if (await askPhoneMusic() === 'never_ask_again') Linking.openSettings();
    } catch (error) {
      console.error('[MyMusic] permission', error);
    }
  };

  const openVideo = useCallback(async (video) => {
    noteUse('play');
    pausePlayer();
    try {
      const data = await MediaStoreModule.getContentUri(video.uri.replace('file://', ''));
      await IntentLauncher.startActivityAsync('android.intent.action.VIEW', { data, type: 'video/mp4', flags: 1 });
    } catch (error) {
      console.error('[MyMusic] video', error);
      Alert.alert(t.error, t.cannotPlayFile.replace('{error}', error?.message || t.unknownError));
    }
  }, [t]);

  const changePlaylist = (work, failed) => async (...args) => {
    try {
      await work(...args);
      await refreshLibrary();
    } catch (error) {
      console.error('[MyMusic] playlist', error);
      Alert.alert(t.error, failed);
    }
  };

  const openGroup = (group) => navigation.navigate('SongGroup', { kind: tab, id: group.id, name: group.name });

  const phoneCard = ready && permission === false ? (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>{t.phoneMusicTitle}</Text>
      <Text style={styles.cardHint}>{t.phoneMusicHint}</Text>
      <PillButton small primary icon="phone-portrait-outline" title={t.phoneMusicButton} onPress={allowPhone} />
    </View>
  ) : null;

  const nothing = (text) => (ready
    ? <Text style={styles.empty}>{words ? t.noSearchResults : text}</Text>
    : <ActivityIndicator color={C.accent} style={styles.loading} />);

  const cell = (width - 40 - 14) / 2;

  return (
    <Screen>
      <AppHeader title={t.tabMyFiles} onLogoPress={() => navigation.navigate('MusicRecognition')}>
        <IconButton icon={query === null ? 'search' : 'close'} size={22} label={query === null ? t.search : t.close} onPress={() => { setQuery(query === null ? '' : null); Keyboard.dismiss(); }} />
      </AppHeader>

      {query === null ? null : (
        <TextInput
          style={styles.search}
          value={query}
          onChangeText={setQuery}
          placeholder={t.searchSongs}
          placeholderTextColor={C.sub}
          autoFocus
          returnKeyType="search"
        />
      )}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.tabs} contentContainerStyle={styles.tabsRow} keyboardShouldPersistTaps="handled">
        {tabs.map((name) => (
          <TouchableOpacity key={name} style={[styles.tab, tab === name && styles.tabOn]} onPress={() => setTab(name)} accessibilityRole="tab" accessibilityState={{ selected: tab === name }}>
            <Text style={[styles.tabText, tab === name && styles.tabTextOn]}>{t[name]}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {tab === 'tabSongs' || tab === 'video' ? (
        <SongList
          key={tab}
          songs={shown}
          t={t}
          ads
          showSource={tab === 'tabSongs' && permission}
          onOpen={tab === 'video' ? openVideo : undefined}
          empty={phoneCard && tab === 'tabSongs' && !words ? null : nothing(t.noSongs)}
          header={(
            <>
              {tab === 'tabSongs' ? phoneCard : null}
              {tab === 'tabSongs' ? <PlayButtons songs={shown} t={t} /> : null}
              {shown.length ? (
                <TouchableOpacity style={styles.sort} onPress={() => setChoosing(true)} accessibilityRole="button">
                  <Text style={styles.count}>{t.songCount.replace('{n}', shown.length)}</Text>
                  <Text style={styles.sortText}>{[tab === 'tabSongs' && permission && t[source], t[sort]].filter(Boolean).join(' · ')}</Text>
                  <Ionicons name="chevron-down" size={15} color={C.sub} />
                </TouchableOpacity>
              ) : null}
            </>
          )}
        />
      ) : tab === 'artists' ? (
        <FlatList
          key="artists"
          data={shownGroups}
          keyExtractor={(g) => g.id || '-'}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.list}
          ListEmptyComponent={nothing(t.noSongs)}
          renderItem={({ item }) => (
            <TouchableOpacity style={styles.artist} onPress={() => openGroup(item)} activeOpacity={0.7} accessibilityRole="button">
              <Artwork uri={item.songs[0].art} zoom={item.songs[0].artZoom} size={50} radius={25} />
              <Text style={styles.artistName} numberOfLines={1}>{item.name || t.noArtist}</Text>
              <Text style={styles.count}>{t.songCount.replace('{n}', item.songs.length)}</Text>
              <Ionicons name="chevron-forward" size={17} color={C.sub} />
            </TouchableOpacity>
          )}
        />
      ) : (
        <FlatList
          key="grid"
          data={shownGroups}
          numColumns={2}
          keyExtractor={(g) => String(g.id)}
          keyboardShouldPersistTaps="handled"
          columnWrapperStyle={styles.gridRow}
          contentContainerStyle={styles.grid}
          ListHeaderComponent={tab === 'playlists' ? <PillButton small icon="add" title={t.managePlaylists} style={styles.manage} onPress={() => setManaging(true)} /> : null}
          ListEmptyComponent={nothing(tab === 'albums' ? t.noAlbums : t.noPlaylists)}
          renderItem={({ item }) => (
            <TouchableOpacity style={{ width: cell }} onPress={() => openGroup(item)} activeOpacity={0.8} accessibilityRole="button">
              <Mosaic songs={item.songs} size={cell} />
              <Text style={styles.cellName} numberOfLines={1}>{item.name}</Text>
              <Text style={styles.cellCount} numberOfLines={1}>
                {[tab === 'albums' && item.songs[0].artist, t.songCount.replace('{n}', item.songs.length)].filter(Boolean).join(' · ')}
              </Text>
            </TouchableOpacity>
          )}
        />
      )}

      <BottomSheet visible={choosing} onClose={() => setChoosing(false)} closeLabel={t.close}>
        {tab === 'tabSongs' && permission ? (
          <View style={styles.sources}>
            {Object.keys(SOURCES).map((name) => (
              <TouchableOpacity key={name} style={[styles.tab, styles.sourceTab, source === name && styles.tabOn]} onPress={() => { setSource(name); setChoosing(false); }} accessibilityRole="button" accessibilityState={{ selected: source === name }}>
                <Text style={[styles.tabText, source === name && styles.tabTextOn]}>{t[name]}</Text>
              </TouchableOpacity>
            ))}
          </View>
        ) : null}
        {Object.keys(SORTS).map((name) => (
          <TouchableOpacity key={name} style={styles.choice} onPress={() => { setSort(name); setChoosing(false); }} accessibilityRole="button" accessibilityState={{ selected: sort === name }}>
            <Text style={[styles.choiceText, sort === name && styles.choiceOn]}>{t[name]}</Text>
            {sort === name ? <Ionicons name="checkmark" size={20} color={C.accent} /> : null}
          </TouchableOpacity>
        ))}
      </BottomSheet>

      <PinManagerModal
        visible={managing}
        onClose={() => setManaging(false)}
        pins={playlists.map((p) => ({ pin_id: p.playlist_id, pin_name: p.playlist_name }))}
        onPinCreate={changePlaylist(async (name) => { await createPlaylist(name); noteUse('playlist'); }, t.playlistGroupCreateError)}
        onPinUpdate={changePlaylist(updatePlaylist, t.playlistGroupRenameError)}
        onPinDelete={changePlaylist(deletePlaylist, t.playlistGroupDeleteError)}
        labelType="playlist"
        files={[...songs, ...videos]}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  search: { height: 46, marginHorizontal: 20, marginBottom: 8, paddingHorizontal: 18, borderWidth: 1, borderColor: C.line, borderRadius: 23, fontSize: 15, color: C.text, backgroundColor: C.card },
  tabs: { flexGrow: 0, flexShrink: 0 },
  tabsRow: { gap: 8, paddingHorizontal: 20, paddingTop: 4, paddingBottom: 14 },
  tab: { minHeight: 38, justifyContent: 'center', paddingHorizontal: 16, borderWidth: 1, borderColor: C.line, borderRadius: 19, backgroundColor: C.card },
  tabOn: { borderColor: C.accent, backgroundColor: C.selected },
  tabText: { fontSize: 14, fontWeight: '600', color: C.sub },
  tabTextOn: { color: C.accent },
  card: { gap: 8, marginHorizontal: 20, marginBottom: 16, padding: 18, borderWidth: 1, borderColor: C.line, borderRadius: 18, backgroundColor: C.card },
  cardTitle: { fontSize: 16, fontWeight: '700', color: C.text },
  cardHint: { marginBottom: 6, fontSize: 14, lineHeight: 20, color: C.sub },
  sort: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 48, paddingHorizontal: 20 },
  count: { fontSize: 13, color: C.sub },
  sortText: { flex: 1, textAlign: 'right', fontSize: 13, fontWeight: '600', color: C.sub },
  empty: { marginTop: 60, paddingHorizontal: 40, textAlign: 'center', fontSize: 15, lineHeight: 22, color: C.sub },
  loading: { marginTop: 60 },
  list: { paddingBottom: 24 },
  artist: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 66, paddingHorizontal: 20 },
  artistName: { flex: 1, fontSize: 15, fontWeight: '600', color: C.text },
  grid: { paddingHorizontal: 20, paddingBottom: 24, gap: 18 },
  gridRow: { gap: 14 },
  manage: { alignSelf: 'stretch' },
  mosaic: { flexDirection: 'row', flexWrap: 'wrap', borderRadius: 16, overflow: 'hidden' },
  cellName: { marginTop: 8, fontSize: 15, fontWeight: '700', color: C.text },
  cellCount: { marginTop: 2, fontSize: 13, color: C.sub },
  sources: { flexDirection: 'row', gap: 8, paddingHorizontal: 20, paddingBottom: 10 },
  sourceTab: { flex: 1, alignItems: 'center' },
  choice: { flexDirection: 'row', alignItems: 'center', minHeight: 50, paddingHorizontal: 22 },
  choiceText: { flex: 1, fontSize: 16, color: C.text },
  choiceOn: { fontWeight: '700', color: C.accent },
});
