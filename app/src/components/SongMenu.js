import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, Alert, StyleSheet } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import Artwork from './Artwork';
import BottomSheet from './BottomSheet';
import PlaylistPicker from './PlaylistPicker';
import SongNameSheet from './SongNameSheet';
import { showSaveToast } from './SaveToast';
import { C } from '../theme';
import { useLanguage } from '../contexts/LanguageContext';
import { translations } from '../locales/translations';
import { saveFileToDevice, shareDownloadedFile, sharePhoneFile } from '../services/downloadService';
import { isForeignSong, openLyrics } from '../services/lyrics';
import { deleteSong, refreshLibrary } from '../services/musicLibrary';
import { addToQueue, playSongs, playVideo } from '../services/player';
import { openInSamsungMusic, useSamsungMusic } from '../services/samsungMusic';
import { shareSong } from '../services/shareSong';

/** 노래의 ⋮ 메뉴. song 이 있으면 열린다. onPick = 이 노래부터 여러 개 고르기. onLeave = 다른 화면으로 가기 전에 할 일(재생 화면 닫기) */
export default function SongMenu({ song, onClose, onLeave, onPick }) {
  const navigation = useNavigation();
  const { currentLanguage } = useLanguage();
  const t = translations[currentLanguage] || translations.ko;
  const hasSamsungMusic = useSamsungMusic();
  const [picking, setPicking] = useState(null);
  const [naming, setNaming] = useState(null);
  const file = song?.file;

  const run = (work) => async () => {
    onClose();
    try {
      await work();
    } catch (error) {
      console.error('[SongMenu]', error);
      Alert.alert(t.error, (currentLanguage === 'ko' && error?.message) || t.unknownError);
    }
  };

  const remove = (withPhone) => async () => {
    try {
      await deleteSong(song, withPhone);
    } catch (error) {
      console.error('[SongMenu] delete', error);
      Alert.alert(t.error, t.deleteFileError);
      refreshLibrary();
    }
  };

  const askDelete = () => {
    const question = song.isVideo ? t.deleteVideoTitle : t.deleteSongTitle;
    const name = `${song.title}\n\n`;
    const cancel = { text: t.cancel, style: 'cancel' };
    if (song.source === 'app' && song.copies.length) {
      Alert.alert(question, `${name}${t.deleteAlsoPhone} ${t.deleteForever}`, [
        cancel,
        { text: t.deleteAppOnly, onPress: remove(false) },
        { text: t.deleteBoth, style: 'destructive', onPress: remove(true) },
      ]);
    } else {
      const copies = song.copies.length > 1 ? `${t.deleteCopies.replace('{n}', song.copies.length)} ` : '';
      const twin = song.twin ? `${song.source === 'app' ? t.deleteInAppOnly : t.deleteInPhoneOnly} ` : '';
      Alert.alert(question, `${name}${twin}${copies}${t.deleteForever}`, [cancel, { text: t.delete, style: 'destructive', onPress: remove(true) }]);
    }
  };

  const enqueue = (next) => run(async () => {
    await addToQueue(song, next);
    showSaveToast({ title: next ? t.addedNext : t.addedLast, message: song.title, done: true });
  });

  const items = song ? [
    song.isVideo && { icon: 'videocam-outline', label: t.watchPicked, onPress: run(() => playVideo(song)) },
    song.isVideo && { icon: 'headset-outline', label: t.soundOnly, onPress: run(() => playSongs([song])) },
    !song.isVideo && { icon: 'play-skip-forward-outline', label: t.playNext, onPress: enqueue(true) },
    !song.isVideo && { icon: 'list-outline', label: t.playLast, onPress: enqueue(false) },
    { icon: 'add-circle-outline', label: t.addToPlaylist, onPress: () => { onClose(); setPicking(song); } },
    onPick && { icon: 'checkmark-circle-outline', label: t.pickMany, onPress: () => { onClose(); onPick(); } },
    !song.isVideo && { icon: 'document-text-outline', label: t.lyrics, onPress: run(() => openLyrics(song, currentLanguage)) },
    !song.isVideo && isForeignSong(song, currentLanguage) && { icon: 'language-outline', label: t.lyricsTranslated, onPress: run(() => openLyrics(song, currentLanguage, true)) },
    (!song.isVideo || song.videoId) && { icon: 'share-social-outline', label: song.isVideo ? t.shareVideoMenu : t.shareSongMenu, onPress: run(() => shareSong(song, t)) },
    file && { icon: 'paper-plane-outline', label: t.sendFile, onPress: run(() => shareDownloadedFile(file.fileUri, song.title, file.isVideo, file.videoId)) },
    !file && song.isVideo && { icon: 'paper-plane-outline', label: t.sendFile, onPress: run(() => sharePhoneFile(song.uri, song.mime, song.fileName)) },
    file && !file.isVideo && hasSamsungMusic && { icon: 'musical-notes-outline', label: t.samsungMusic, onPress: run(() => openInSamsungMusic(file).then(refreshLibrary)) },
    file && {
      icon: 'save-outline',
      label: t.saveToPhone,
      onPress: run(async () => {
        await saveFileToDevice(file.fileUri, file.fileName, file.isVideo, file.videoId);
        showSaveToast({ title: t.savedShort, message: song.title, done: true });
        refreshLibrary();
      }),
    },
    song.videoId && {
      icon: 'information-circle-outline',
      label: t.openVideoPage,
      onPress: run(async () => {
        onLeave?.();
        navigation.navigate('Main', { screen: 'Search', params: { url: `https://www.youtube.com/watch?v=${song.videoId}`, timestamp: Date.now(), forceUpdate: true, forceReload: true } });
      }),
    },
    { icon: 'create-outline', label: t.editName, onPress: () => { onClose(); setNaming(song); } },
    { icon: 'trash-outline', label: t.delete, color: C.danger, onPress: () => { onClose(); askDelete(); } },
  ].filter(Boolean) : [];

  return (
    <>
      <BottomSheet visible={!!song} onClose={onClose} closeLabel={t.close}>
        {song ? (
          <View style={styles.head}>
            <Artwork uri={song.art} zoom={song.artZoom} size={46} />
            <View style={styles.headText}>
              <Text style={styles.title} numberOfLines={1}>{song.title}</Text>
              <Text style={styles.artist} numberOfLines={1}>{song.artist || song.folder || t.noArtist}</Text>
            </View>
          </View>
        ) : null}
        <ScrollView style={styles.items} bounces={false}>
          {items.map((it) => (
            <TouchableOpacity key={it.icon} style={styles.item} onPress={it.onPress} accessibilityRole="button">
              <Ionicons name={it.icon} size={22} color={it.color || C.text} />
              <Text style={[styles.label, it.color && { color: it.color }]}>{it.label}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </BottomSheet>
      <PlaylistPicker song={picking} t={t} onClose={() => setPicking(null)} />
      <SongNameSheet song={naming} t={t} onClose={() => setNaming(null)} />
    </>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingBottom: 14, marginBottom: 4, borderBottomWidth: 1, borderBottomColor: C.line },
  headText: { flex: 1, marginLeft: 12 },
  title: { fontSize: 16, fontWeight: '700', color: C.text },
  artist: { marginTop: 3, fontSize: 13, color: C.sub },
  items: { flexGrow: 0, flexShrink: 1 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 50, paddingHorizontal: 22 },
  label: { fontSize: 16, color: C.text },
});
