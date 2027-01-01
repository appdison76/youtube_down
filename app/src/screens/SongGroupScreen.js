import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Artwork from '../components/Artwork';
import SongList, { PlayButtons } from '../components/SongList';
import PickHeader from '../components/PickHeader';
import { Screen, AppHeader } from '../components/ui';
import { C } from '../theme';
import { useLanguage } from '../contexts/LanguageContext';
import { translations } from '../locales/translations';
import { usePick } from '../services/pick';
import { autoList } from '../services/autoLists';
import { songsIn, useLibrary } from '../services/musicLibrary';

/** 한 앨범, 한 가수, 한 재생목록의 노래. kind = 'albums' | 'artists' | 'playlists' | 'auto' */
export default function SongGroupScreen({ navigation, route }) {
  const { kind, id, name } = route.params;
  const { currentLanguage } = useLanguage();
  const t = translations[currentLanguage] || translations.ko;
  const { songs, videos } = useLibrary();
  const mine = useMemo(() => {
    if (kind === 'playlists') return songsIn(id, [...songs, ...videos]);
    if (kind === 'auto') return autoList(id, songs);
    return songs.filter((s) => s[kind === 'albums' ? 'album' : 'artist'].toLowerCase() === id);
  }, [songs, videos, kind, id]);
  const clips = mine.filter((s) => s.isVideo).length;
  const count = !clips ? t.songCount.replace('{n}', mine.length)
    : clips === mine.length ? t.videoCount.replace('{n}', clips)
      : t.mixCount.replace('{s}', mine.length - clips).replace('{v}', clips);
  const title = (kind === 'auto' && t[id]) || name || t.noArtist;

  const pick = usePick(mine);

  return (
    <Screen>
      {pick.on ? <PickHeader pick={pick} t={t} /> : <AppHeader title={title} onBack={() => navigation.goBack()} />}
      <SongList
        songs={mine}
        t={t}
        pick={pick}
        playlistId={kind === 'playlists' ? id : undefined}
        atBottom
        ranked={id === 'autoMost'}
        empty={<Text style={styles.empty}>{kind === 'playlists' ? t.emptyPlaylist : kind === 'auto' ? t.autoEmpty : t.noSongs}</Text>}
        header={kind === 'auto' && mine.length ? (
          <View style={styles.auto}>
            <Text style={styles.hint}>{t[`${id}Hint`]}</Text>
            <PlayButtons songs={mine} t={t} />
          </View>
        ) : mine.length ? (
          <View style={styles.header}>
            <Artwork uri={mine[0].art} zoom={mine[0].artZoom} size={150} radius={kind === 'artists' ? 75 : 20} />
            <Text style={styles.name} numberOfLines={2}>{title}</Text>
            <Text style={styles.count}>{count}</Text>
            <PlayButtons songs={mine} t={t} style={styles.buttons} />
            {clips && clips < mine.length ? <Text style={styles.mix}>{t.mixHint}</Text> : null}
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
  auto: { gap: 14, paddingBottom: 10 },
  hint: { paddingHorizontal: 20, fontSize: 14, color: C.sub },
  mix: { marginTop: 10, paddingHorizontal: 20, textAlign: 'center', fontSize: 13, color: C.sub },
  buttons: { alignSelf: 'stretch' },
  empty: { marginTop: 80, paddingHorizontal: 40, textAlign: 'center', fontSize: 15, lineHeight: 22, color: C.sub },
});
