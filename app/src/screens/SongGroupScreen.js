import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Artwork from '../components/Artwork';
import SongList, { PlayButtons } from '../components/SongList';
import { Screen, AppHeader } from '../components/ui';
import { C } from '../theme';
import { useLanguage } from '../contexts/LanguageContext';
import { translations } from '../locales/translations';
import { useLibrary } from '../services/musicLibrary';

/** 한 앨범, 한 가수, 한 재생목록의 노래. kind = 'albums' | 'artists' | 'playlists' */
export default function SongGroupScreen({ navigation, route }) {
  const { kind, id, name } = route.params;
  const { currentLanguage } = useLanguage();
  const t = translations[currentLanguage] || translations.ko;
  const { songs, videos } = useLibrary();
  const mine = useMemo(() => {
    if (kind === 'playlists') return [...songs, ...videos].filter((s) => s.playlist_ids.includes(id));
    return songs.filter((s) => s[kind === 'albums' ? 'album' : 'artist'].toLowerCase() === id);
  }, [songs, videos, kind, id]);
  const title = name || t.noArtist;

  return (
    <Screen>
      <AppHeader title={title} onBack={() => navigation.goBack()} />
      <SongList
        songs={mine}
        t={t}
        empty={<Text style={styles.empty}>{kind === 'playlists' ? t.emptyPlaylist : t.noSongs}</Text>}
        header={mine.length ? (
          <View style={styles.header}>
            <Artwork uri={mine[0].art} zoom={mine[0].artZoom} size={150} radius={kind === 'artists' ? 75 : 20} />
            <Text style={styles.name} numberOfLines={2}>{title}</Text>
            <Text style={styles.count}>{t.songCount.replace('{n}', mine.length)}</Text>
            <PlayButtons songs={mine} t={t} style={styles.buttons} />
          </View>
        ) : null}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { alignItems: 'center', paddingTop: 8, paddingBottom: 14 },
  name: { marginTop: 14, paddingHorizontal: 30, textAlign: 'center', fontSize: 19, fontWeight: '700', color: C.text },
  count: { marginTop: 4, marginBottom: 16, fontSize: 13, color: C.sub },
  buttons: { alignSelf: 'stretch' },
  empty: { marginTop: 80, paddingHorizontal: 40, textAlign: 'center', fontSize: 15, lineHeight: 22, color: C.sub },
});
