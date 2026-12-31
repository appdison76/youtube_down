import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Artwork from './Artwork';
import { IconButton } from './ui';
import { C } from '../theme';
import { useLanguage } from '../contexts/LanguageContext';
import { translations } from '../locales/translations';
import { findSong } from '../services/musicLibrary';
import { nextSong, stopPlayer, togglePlay, usePlayer, usePosition } from '../services/player';

export const MINI_PLAYER_HEIGHT = 62;

function Progress({ duration }) {
  const position = usePosition();
  return <View style={[styles.progress, { width: `${duration ? Math.min(100, (position / duration) * 100) : 0}%` }]} />;
}

/** 모든 화면 아래에 나오는 재생 막대. 튼 노래가 없으면 보이지 않는다. atBottom = 아래에 탭이 없는 화면 */
export default function MiniPlayer({ atBottom }) {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { currentLanguage } = useLanguage();
  const t = translations[currentLanguage] || translations.ko;
  const { track, isPlaying, hasNext, duration } = usePlayer();
  if (!track) return null;
  return (
    <View style={[styles.bar, atBottom && { paddingBottom: insets.bottom }]}>
      <View style={styles.track}><Progress duration={duration} /></View>
      <View style={styles.row}>
        <TouchableOpacity style={styles.main} onPress={() => navigation.navigate('Player')} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel={`${t.nowPlaying} ${track.title}`}>
          <Artwork uri={track.art} zoom={findSong(track.id)?.artZoom} size={42} radius={8} />
          <View style={styles.text}>
            <Text style={styles.title} numberOfLines={1}>{track.title}</Text>
            <Text style={styles.artist} numberOfLines={1}>{track.artist || t.noArtist}</Text>
          </View>
        </TouchableOpacity>
        <IconButton icon={isPlaying ? 'pause' : 'play'} size={26} label={isPlaying ? t.pause : t.play} onPress={togglePlay} />
        <IconButton icon="play-skip-forward" size={21} color={hasNext ? C.text : C.line} label={t.nextSong} onPress={nextSong} />
        <IconButton icon="close" size={22} color={C.sub} label={t.close} onPress={stopPlayer} />
      </View>
    </View>
  );
}

/** 탭이 없는 화면에도 재생 막대를 붙인다 */
export const withMiniPlayer = (ScreenComponent) => function ScreenWithMiniPlayer(props) {
  return (
    <View style={styles.screen}>
      <View style={styles.screen}><ScreenComponent {...props} /></View>
      <MiniPlayer atBottom />
    </View>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  bar: { backgroundColor: C.cardAlt },
  track: { height: 2, backgroundColor: C.line },
  progress: { height: 2, backgroundColor: C.accent },
  row: { flexDirection: 'row', alignItems: 'center', height: MINI_PLAYER_HEIGHT - 2, paddingLeft: 14, paddingRight: 4 },
  main: { flex: 1, flexDirection: 'row', alignItems: 'center', height: '100%' },
  text: { flex: 1, marginLeft: 12, marginRight: 4 },
  title: { fontSize: 14, fontWeight: '700', color: C.text },
  artist: { marginTop: 2, fontSize: 12, color: C.sub },
});
