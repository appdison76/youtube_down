import React, { useCallback, useMemo, useState } from 'react';
import { View, FlatList, StyleSheet } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AdBanner from './AdBanner';
import SongMenu from './SongMenu';
import SongRow from './SongRow';
import SongPickBar from './SongPickBar';
import { PillButton } from './ui';
import { playSongs, usePlayer } from '../services/player';

const FIRST_AD = 5; // 다섯 번째 노래 다음에 한 번
const AD_EVERY = 12; // 그 뒤로는 열두 곡마다

/** 밀리초를 3:05 나 1:02:05 로 */
const lengthOf = (ms) => {
  const s = Math.round(ms / 1000);
  const two = (n) => String(n).padStart(2, '0');
  return s < 3600 ? `${Math.floor(s / 60)}:${two(s % 60)}` : `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
};

/** 모두 듣기, 섞어 듣기 버튼 */
export function PlayButtons({ songs, t, style }) {
  if (!songs.length) return null;
  return (
    <View style={[styles.buttons, style]}>
      <PillButton small primary icon="play" title={t.playAll} style={styles.button} onPress={() => playSongs(songs, { shuffle: false })} />
      <PillButton small icon="shuffle" title={t.shuffleAll} style={styles.button} onPress={() => playSongs(songs, { shuffle: true })} />
    </View>
  );
}

/** 노래 목록. 누르면 그 노래부터 이 목록을 차례로 틀고 재생 화면을 연다. onOpen 을 주면 누를 때 대신 그것을 한다. ranked = 순위와 들은 횟수. pick = 여러 개 고르기(usePick). playlistId = 재생목록 화면이면 그 번호. atBottom = 아래에 탭이 없는 화면 */
export default function SongList({ songs, t, header, empty, showSource, ads, ranked, onOpen, pick, playlistId, atBottom }) {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { track } = usePlayer();
  const [menuSong, setMenuSong] = useState(null);

  const rows = useMemo(() => (ads
    ? songs.flatMap((song, i) => (i >= FIRST_AD && (i - FIRST_AD) % AD_EVERY === 0 ? [{ id: `ad-${i}`, ad: true }, song] : [song]))
    : songs), [songs, ads]);

  const open = useCallback((song) => {
    if (onOpen) {
      onOpen(song);
      return;
    }
    if (track?.id !== song.id) playSongs(songs, { index: songs.indexOf(song) });
    navigation.navigate('Player');
  }, [songs, track?.id, onOpen, navigation]);

  return (
    <>
      <FlatList
        data={rows}
        keyExtractor={(item) => item.id}
        renderItem={({ item, index }) => (item.ad
          ? <AdBanner style={styles.ad} />
          : <SongRow song={item} t={t} playing={track?.id === item.id} showSource={showSource} rank={ranked && index + 1} note={ranked ? t.timesPlayed.replace('{n}', item.plays) : item.isVideo && item.duration ? lengthOf(item.duration) : null} onPress={pick?.on ? pick.toggle : open} onMore={setMenuSong} onLong={pick ? (pick.on ? pick.toggle : pick.start) : setMenuSong} picked={pick?.on ? pick.has(item) : undefined} />)}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        initialNumToRender={12}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.list}
      />
      {pick?.on ? <SongPickBar pick={pick} playlistId={playlistId} videosOnly={songs.every((s) => s.isVideo)} t={t} style={atBottom && !track && { paddingBottom: insets.bottom }} /> : null}
      <SongMenu song={menuSong} onClose={() => setMenuSong(null)} onPick={pick && (() => pick.start(menuSong))} />
    </>
  );
}

const styles = StyleSheet.create({
  list: { paddingBottom: 24 },
  ad: { marginVertical: 10 },
  buttons: { flexDirection: 'row', gap: 10, paddingHorizontal: 20 },
  button: { flex: 1 },
});
