import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, Image, SectionList, TouchableOpacity, Alert, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { C } from '../theme';
import { Screen, AppHeader, IconButton } from '../components/ui';
import { addFavoriteWithGroup } from '../components/FavoriteGroupSheet';
import { useLanguage } from '../contexts/LanguageContext';
import { translations } from '../locales/translations';
import { searchVideos } from '../services/downloadService';
import { getFoundSongs, setFoundSongVideo, deleteFoundSong, clearFoundSongs, getFavorites, removeFavorite } from '../services/database';
import { noteUse } from '../services/usage';
import { listenTo, needsVideo } from '../services/listenApps';

const LOCALES = { ko: 'ko-KR', en: 'en-US', ja: 'ja-JP', zh: 'zh-CN' };
const videoUrl = (id) => `https://www.youtube.com/watch?v=${id}`;

/** 내가 찾은 노래: 찾을 때마다 저절로 쌓인다 (폰 안에만 저장) */
export default function FoundSongsScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const { currentLanguage } = useLanguage();
  const t = translations[currentLanguage] || translations.ko;
  const locale = LOCALES[currentLanguage] || 'ko-KR';
  const [songs, setSongs] = useState(null);
  const [favorites, setFavorites] = useState(new Set());
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(async () => {
    try {
      const [list, favs] = await Promise.all([getFoundSongs(), getFavorites()]);
      setSongs(list);
      setFavorites(new Set(favs.map((f) => f.video_id)));
    } catch (error) {
      console.error('[FoundSongs] load', error);
      setSongs((prev) => prev || []);
    }
  }, []);

  useEffect(() => navigation.addListener('focus', load), [navigation, load]);

  const sections = useMemo(() => {
    const today = new Date().toDateString();
    const yesterday = new Date(Date.now() - 86400000).toDateString();
    const result = [];
    (songs || []).forEach((song) => {
      const date = new Date(song.found_at);
      const key = date.toDateString();
      if (result[result.length - 1]?.key !== key) {
        const title = key === today ? t.today : key === yesterday ? t.yesterday : date.toLocaleDateString(locale, { year: 'numeric', month: 'long', day: 'numeric' });
        result.push({ key, title, data: [] });
      }
      result[result.length - 1].data.push(song);
    });
    return result;
  }, [songs, t, locale]);

  // 찾을 때 영상을 못 받아 둔 노래는 지금 찾아서 채운다
  const withVideo = async (song) => {
    if (song.video_id) return song;
    setBusyId(song.id);
    try {
      const [video] = await searchVideos(`${song.title} ${song.artist}`.trim(), 10);
      if (!video) {
        Alert.alert(t.notice, t.musicRecognitionNoYouTubeResults);
        return null;
      }
      await setFoundSongVideo(song.id, video);
      const next = { ...song, video_id: video.id, thumbnail: video.thumbnail || '', author: video.author || '' };
      setSongs((prev) => prev.map((s) => (s.id === song.id ? next : s)));
      return next;
    } finally {
      setBusyId(null);
    }
  };

  useEffect(() => noteUse('list'), []);

  const play = async (song) => {
    try {
      const ready = (await needsVideo()) ? await withVideo(song) : song;
      if (ready) await listenTo({ title: ready.title, artist: ready.artist, videoId: ready.video_id });
    } catch (error) {
      console.error('[FoundSongs] play', error);
      Alert.alert(t.error, t.cannotOpenVideo);
    }
  };

  const toggleFavorite = async (song) => {
    try {
      const ready = await withVideo(song);
      if (!ready) return;
      const id = ready.video_id;
      if (favorites.has(id)) {
        await removeFavorite(id);
        setFavorites((prev) => new Set([...prev].filter((x) => x !== id)));
        return;
      }
      const title = [ready.title, ready.artist].filter(Boolean).join(' - ');
      const saved = await addFavoriteWithGroup({ id, title, url: videoUrl(id), thumbnail: ready.thumbnail, author: ready.author });
      if (saved) setFavorites((prev) => new Set(prev).add(id));
    } catch (error) {
      console.error('[FoundSongs] favorite', error);
      Alert.alert(t.error, t.favoriteSaveError);
    }
  };

  const askDelete = (song) => {
    Alert.alert(t.foundSongDelete, song.title, [
      { text: t.cancel, style: 'cancel' },
      { text: t.delete, style: 'destructive', onPress: () => deleteFoundSong(song.id).then(load).catch(() => {}) },
    ]);
  };

  const askClear = () => {
    Alert.alert(t.foundSongsClear, t.foundSongsClearHint, [
      { text: t.cancel, style: 'cancel' },
      { text: t.delete, style: 'destructive', onPress: () => clearFoundSongs().then(load).catch(() => {}) },
    ]);
  };

  const renderItem = ({ item }) => {
    const isFavorite = !!item.video_id && favorites.has(item.video_id);
    const busy = busyId === item.id;
    const time = new Date(item.found_at).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
    return (
      <TouchableOpacity style={[styles.row, busy && styles.busy]} disabled={busy} activeOpacity={0.7} onPress={() => play(item)} onLongPress={() => askDelete(item)}>
        {item.thumbnail ? (
          <Image source={{ uri: item.thumbnail }} style={styles.thumb} resizeMode="cover" />
        ) : (
          <View style={[styles.thumb, styles.center]}>
            <Ionicons name="musical-notes" size={22} color={C.accent} />
          </View>
        )}
        <View style={styles.text}>
          <Text style={styles.title} numberOfLines={1}>{item.title}</Text>
          <Text style={styles.sub} numberOfLines={1}>{[item.artist, time].filter(Boolean).join(' · ')}</Text>
        </View>
        <IconButton icon="play" size={20} color={C.accent} label={t.play} onPress={() => play(item)} />
        <IconButton icon={isFavorite ? 'star' : 'star-outline'} size={21} color={isFavorite ? C.accent : C.sub} label={t.addToFavorites} onPress={() => toggleFavorite(item)} />
      </TouchableOpacity>
    );
  };

  return (
    <Screen>
      <AppHeader title={t.foundSongs} onBack={() => navigation.goBack()}>
        {songs?.length ? <IconButton icon="trash-outline" size={21} label={t.foundSongsClear} onPress={askClear} /> : null}
      </AppHeader>
      <SectionList
        sections={sections}
        keyExtractor={(item) => String(item.id)}
        renderItem={renderItem}
        renderSectionHeader={({ section }) => <Text style={styles.day}>{section.title}</Text>}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 20, paddingBottom: insets.bottom + 20 }}
        ListEmptyComponent={songs ? (
          <View style={styles.empty}>
            <Ionicons name="musical-notes-outline" size={52} color={C.line} />
            <Text style={styles.emptyText}>{t.foundSongsEmpty}</Text>
          </View>
        ) : null}
        ListFooterComponent={songs?.length ? <Text style={styles.hint}>{t.foundSongsHint}</Text> : null}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  day: { marginTop: 16, marginBottom: 4, fontSize: 13, fontWeight: '600', color: C.sub },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 68, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  busy: { opacity: 0.5 },
  thumb: { width: 50, height: 50, borderRadius: 10, backgroundColor: C.selected },
  center: { alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, marginLeft: 12 },
  title: { fontSize: 16, fontWeight: '600', color: C.text },
  sub: { marginTop: 3, fontSize: 13, color: C.sub },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingBottom: 80 },
  emptyText: { marginTop: 14, fontSize: 15, lineHeight: 23, textAlign: 'center', color: C.sub },
  hint: { marginTop: 16, fontSize: 12, textAlign: 'center', color: C.sub },
});
