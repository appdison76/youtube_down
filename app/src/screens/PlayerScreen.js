import React, { useEffect, useRef, useState } from 'react';
import { View, Text, FlatList, TouchableOpacity, Alert, PanResponder, StyleSheet, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import Artwork from '../components/Artwork';
import BottomSheet from '../components/BottomSheet';
import PlaylistPicker from '../components/PlaylistPicker';
import SongMenu from '../components/SongMenu';
import SongRow from '../components/SongRow';
import { Screen, IconButton } from '../components/ui';
import { C, BUTTON_GRADIENT } from '../theme';
import { useLanguage } from '../contexts/LanguageContext';
import { translations } from '../locales/translations';
import { isForeignSong, openLyrics } from '../services/lyrics';
import { findSong, useLibrary } from '../services/musicLibrary';
import { getQueue, jumpTo, nextRepeat, nextSong, previousSong, seekTo, togglePlay, toggleShuffle, usePlayer, usePosition } from '../services/player';
import { shareSong } from '../services/shareSong';

const clock = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const rest = String(s % 60).padStart(2, '0');
  return s < 3600 ? `${Math.floor(s / 60)}:${rest}` : `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${rest}`;
};

const clamp = (x) => Math.min(1, Math.max(0, x));

/** 끌어서 옮기는 재생 위치 막대 */
function SeekBar({ duration, label }) {
  const position = usePosition();
  const [drag, setDrag] = useState(null); // 끄는 동안의 위치 0~1
  const width = useRef(1);
  const start = useRef(0);
  const total = useRef(duration);
  total.current = duration;

  const responder = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => total.current > 0,
    onMoveShouldSetPanResponder: () => total.current > 0,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e) => {
      start.current = e.nativeEvent.locationX;
      setDrag(clamp(start.current / width.current));
    },
    onPanResponderMove: (_, g) => setDrag(clamp((start.current + g.dx) / width.current)),
    onPanResponderRelease: (_, g) => {
      const to = clamp((start.current + g.dx) / width.current);
      seekTo(to * total.current).finally(() => setDrag(null));
    },
    onPanResponderTerminate: () => setDrag(null),
  })).current;

  const part = drag ?? (duration ? clamp(position / duration) : 0);
  const now = drag === null ? position : drag * duration;
  return (
    <View>
      <View
        style={styles.seek}
        onLayout={(e) => { width.current = e.nativeEvent.layout.width; }}
        {...responder.panHandlers}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ text: `${clock(now)} / ${clock(duration)}` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => seekTo(Math.max(0, position + (e.nativeEvent.actionName === 'increment' ? 10000 : -10000)))}
      >
        <View style={styles.seekLine} pointerEvents="none"><View style={[styles.seekDone, { width: `${part * 100}%` }]} /></View>
        <View style={[styles.knob, { left: `${part * 100}%` }, drag !== null && styles.knobBig]} pointerEvents="none" />
      </View>
      <View style={styles.times}>
        <Text style={styles.time}>{clock(now)}</Text>
        <Text style={styles.time}>{clock(duration)}</Text>
      </View>
    </View>
  );
}

/** 다음에 나올 노래들. 누르면 그 노래로 넘어간다 */
function Queue({ visible, onClose, t }) {
  const { index, count, shuffle } = usePlayer();
  const [songs, setSongs] = useState([]);
  useEffect(() => {
    if (visible) getQueue().then(setSongs, () => {});
  }, [visible, index, count, shuffle]);
  const at = songs.findIndex((s) => s.index === index);
  const next = songs.slice(Math.max(0, at));
  return (
    <BottomSheet visible={visible} onClose={onClose} closeLabel={t.close}>
      <Text style={styles.queueTitle}>{t.upNext}</Text>
      <FlatList
        style={styles.queue}
        data={next}
        keyExtractor={(s) => String(s.index)}
        renderItem={({ item }) => (
          <SongRow
            song={{ ...item, artZoom: findSong(item.id)?.artZoom, artist: item.artist || '' }}
            t={t}
            playing={item.index === index}
            onPress={() => jumpTo(item.index)}
          />
        )}
      />
    </BottomSheet>
  );
}

const REPEAT_LABEL = { off: 'repeatOff', all: 'repeatAll', one: 'repeatOne' };

/** 큰 재생 화면 */
export default function PlayerScreen({ navigation }) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { currentLanguage } = useLanguage();
  const t = translations[currentLanguage] || translations.ko;
  const { track, isPlaying, duration = 0, hasNext, shuffle, repeat = 'off' } = usePlayer();
  useLibrary(); // 목록이 새로 읽히면 ⋮ 메뉴의 노래도 새것으로
  const [showQueue, setShowQueue] = useState(false);
  const [menuSong, setMenuSong] = useState(null);
  const [picking, setPicking] = useState(null);

  // 재생을 끝냈거나 노래를 지웠으면 닫는다. 막 열려서 아직 노래가 안 올라온 때는 기다린다
  const had = useRef(!!track);
  useEffect(() => {
    if (track) had.current = true;
    else if (had.current && navigation.canGoBack()) navigation.goBack();
  }, [track, navigation]);

  if (!track) return <Screen><View /></Screen>;

  const song = findSong(track.id);
  const named = { title: track.title, artist: track.artist || '', videoId: song?.videoId };
  const run = (work) => () => Promise.resolve(work()).catch((error) => {
    console.error('[PlayerScreen]', error);
    Alert.alert(t.error, t.unknownError);
  });
  const size = Math.min(width - 56, height * 0.42);
  const actions = [
    { icon: 'list', label: t.upNext, onPress: () => setShowQueue(true) },
    { icon: 'document-text-outline', label: t.lyrics, onPress: run(() => openLyrics(named, currentLanguage)) },
    isForeignSong(named, currentLanguage) && { icon: 'language-outline', label: t.lyricsTranslated, onPress: run(() => openLyrics(named, currentLanguage, true)) },
    song && { icon: 'add-circle-outline', label: t.playlists, a11y: t.addToPlaylist, onPress: () => setPicking(song) },
    { icon: 'share-social-outline', label: t.share, onPress: run(() => shareSong(named, t)) },
  ].filter(Boolean);

  return (
    <Screen>
      <View style={[styles.header, { marginTop: insets.top }]}>
        <IconButton icon="chevron-down" size={28} label={t.close} onPress={() => navigation.goBack()} />
        <Text style={styles.headerText}>{t.nowPlaying}</Text>
        {song ? <IconButton icon="ellipsis-vertical" size={20} label={t.more} onPress={() => setMenuSong(song)} /> : <View style={styles.noButton} />}
      </View>

      <View style={styles.artArea}>
        <Artwork uri={track.art} zoom={song?.artZoom} size={size} radius={24} />
      </View>

      <View style={[styles.bottom, { paddingBottom: insets.bottom + 16 }]}>
        <Text style={styles.title} numberOfLines={2}>{track.title}</Text>
        <Text style={styles.artist} numberOfLines={1}>{track.artist || t.noArtist}</Text>

        <SeekBar key={track.id} duration={duration} label={t.nowPlaying} />

        <View style={styles.controls}>
          <View>
            <IconButton icon="shuffle" color={shuffle ? C.accent : C.sub} label={t.shuffle} onPress={toggleShuffle} />
            {shuffle ? <View style={styles.dot} /> : null}
          </View>
          <IconButton icon="play-skip-back" size={30} style={styles.skip} label={t.previousSong} onPress={previousSong} />
          <TouchableOpacity onPress={togglePlay} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel={isPlaying ? t.pause : t.play}>
            <LinearGradient colors={BUTTON_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.play}>
              <Ionicons name={isPlaying ? 'pause' : 'play'} size={34} color="#fff" style={isPlaying ? null : styles.playIcon} />
            </LinearGradient>
          </TouchableOpacity>
          <IconButton icon="play-skip-forward" size={30} color={hasNext ? C.text : C.line} style={styles.skip} label={t.nextSong} onPress={nextSong} />
          <View>
            <IconButton icon="repeat" color={repeat === 'off' ? C.sub : C.accent} label={t[REPEAT_LABEL[repeat]]} onPress={nextRepeat} />
            {repeat === 'one' ? <Text style={styles.one}>1</Text> : null}
            {repeat === 'all' ? <View style={styles.dot} /> : null}
          </View>
        </View>

        <View style={styles.actions}>
          {actions.map((a) => (
            <TouchableOpacity key={a.icon} style={styles.action} onPress={a.onPress} accessibilityRole="button" accessibilityLabel={a.a11y || a.label}>
              <Ionicons name={a.icon} size={22} color={C.text} />
              <Text style={styles.actionText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{a.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      <Queue visible={showQueue} onClose={() => setShowQueue(false)} t={t} />
      <SongMenu song={menuSong} onClose={() => setMenuSong(null)} />
      <PlaylistPicker song={picking} t={t} onClose={() => setPicking(null)} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', height: 56, paddingHorizontal: 8 },
  headerText: { flex: 1, textAlign: 'center', fontSize: 14, fontWeight: '600', color: C.sub },
  noButton: { width: 44 },
  artArea: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  bottom: { paddingHorizontal: 28 },
  title: { fontSize: 22, lineHeight: 29, fontWeight: '800', color: C.text },
  artist: { marginTop: 6, marginBottom: 14, fontSize: 15, color: C.sub },
  seek: { height: 36, justifyContent: 'center' },
  seekLine: { height: 4, borderRadius: 2, overflow: 'hidden', backgroundColor: C.line },
  seekDone: { height: 4, backgroundColor: C.accent },
  knob: { position: 'absolute', width: 14, height: 14, marginLeft: -7, borderRadius: 7, backgroundColor: C.text },
  knobBig: { transform: [{ scale: 1.5 }] },
  times: { flexDirection: 'row', justifyContent: 'space-between' },
  time: { fontSize: 12, color: C.sub, fontVariant: ['tabular-nums'] },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 14, marginBottom: 20 },
  skip: { width: 56, height: 56 },
  play: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center' },
  playIcon: { marginLeft: 4 },
  dot: { position: 'absolute', bottom: 3, left: 20, width: 4, height: 4, borderRadius: 2, backgroundColor: C.accent },
  one: { position: 'absolute', top: 4, right: 4, fontSize: 11, fontWeight: '800', color: C.accent },
  actions: { flexDirection: 'row', paddingTop: 12, borderTopWidth: 1, borderTopColor: C.line },
  action: { flex: 1, alignItems: 'center', gap: 5, minHeight: 50, justifyContent: 'center', paddingHorizontal: 2 },
  actionText: { fontSize: 12, color: C.sub },
  queueTitle: { paddingHorizontal: 20, paddingBottom: 8, fontSize: 18, fontWeight: '700', color: C.text },
  queue: { flexGrow: 0 },
});
