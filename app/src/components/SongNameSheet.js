import React, { useEffect, useState } from 'react';
import { Alert, View, Text, TextInput, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Artwork from './Artwork';
import BottomSheet from './BottomSheet';
import { showSaveToast } from './SaveToast';
import { PillButton } from './ui';
import { C } from '../theme';
import { renameSong } from '../services/musicLibrary';

/** 제목과 가수를 고치는 창. song 이 있으면 열린다. 파일은 그대로 두고 우리 앱에서 보이는 이름만 바뀐다 */
export default function SongNameSheet({ song, t, onClose }) {
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  useEffect(() => {
    if (!song) return;
    setTitle(song.title);
    setArtist(song.artist);
  }, [song]);
  const ready = !!title.trim();

  const save = async () => {
    onClose();
    try {
      await renameSong(song, title.trim(), artist.trim());
      showSaveToast({ title: t.nameChanged, message: title.trim(), done: true });
    } catch (error) {
      console.error('[SongNameSheet]', error);
      Alert.alert(t.error, t.unknownError);
    }
  };

  const field = (label, value, onChange) => (
    <>
      <Text style={styles.label}>{label}</Text>
      <TextInput style={styles.input} value={value} onChangeText={onChange} maxLength={200} accessibilityLabel={label} />
    </>
  );

  return (
    <BottomSheet visible={!!song} onClose={onClose} closeLabel={t.close}>
      <View style={styles.head}>
        <Artwork uri={song?.art} zoom={song?.artZoom} size={46} />
        <Text style={styles.heading}>{t.editName}</Text>
      </View>
      {field(t.songTitleLabel, title, setTitle)}
      <TouchableOpacity style={styles.swap} disabled={!artist.trim()} onPress={() => { setTitle(artist); setArtist(title); }} accessibilityRole="button">
        <Ionicons name="swap-vertical" size={20} color={artist.trim() ? C.accent : C.line} />
        <Text style={[styles.swapText, !artist.trim() && { color: C.line }]}>{t.swapNames}</Text>
      </TouchableOpacity>
      {field(t.songArtistLabel, artist, setArtist)}
      <Text style={styles.hint}>{t.editNameHint}</Text>
      <PillButton primary title={t.save} disabled={!ready} style={styles.button} onPress={save} />
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 22, paddingBottom: 14 },
  heading: { flex: 1, fontSize: 18, fontWeight: '700', color: C.text },
  label: { marginHorizontal: 22, marginBottom: 6, fontSize: 13, color: C.sub },
  input: { height: 50, marginHorizontal: 22, paddingHorizontal: 16, borderWidth: 1, borderColor: C.line, borderRadius: 14, fontSize: 16, color: C.text, backgroundColor: C.cardAlt },
  swap: { alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingHorizontal: 16 },
  swapText: { fontSize: 15, fontWeight: '700', color: C.accent },
  hint: { marginHorizontal: 22, marginTop: 12, fontSize: 13, lineHeight: 19, color: C.sub },
  button: { marginHorizontal: 22, marginTop: 14, marginBottom: 8 },
});
