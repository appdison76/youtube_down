import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Artwork from './Artwork';
import { IconButton } from './ui';
import { C } from '../theme';

/** 노래 한 줄. picked = 여러 개를 고르는 중이면 골랐는지(true, false), 아니면 비워 둔다. onLong = 길게 눌렀을 때.
 *  playing = 지금 재생기에 올라 있는 노래. onMore 가 없으면 ⋮ 가 나오지 않는다. rank, note = 순위와 오른쪽 작은 글 */
function SongRow({ song, t, playing, showSource, rank, note, onPress, onMore, onLong, picked }) {
  const choosing = picked !== undefined;
  return (
    <View style={[styles.row, playing && styles.playing, picked && styles.picked, choosing && styles.choosing]}>
      <TouchableOpacity style={styles.main} onPress={() => onPress(song)} onLongPress={onLong && (() => onLong(song))} activeOpacity={0.7} accessibilityRole={choosing ? 'checkbox' : 'button'} accessibilityState={choosing ? { checked: picked } : { selected: !!playing }}>
        {choosing ? <Ionicons name={picked ? 'checkmark-circle' : 'ellipse-outline'} size={25} color={picked ? C.accent : C.sub} style={styles.check} /> : null}
        {rank ? <Text style={styles.rank}>{rank}</Text> : null}
        <Artwork uri={song.art} zoom={song.artZoom} size={50} />
        <View style={styles.text}>
          <Text style={[styles.title, playing && styles.titlePlaying]} numberOfLines={1}>{song.title}</Text>
          <View style={styles.meta}>
            {song.isVideo ? <Ionicons name="videocam" size={13} color={C.sub} /> : null}
            {showSource ? <Text style={[styles.source, song.source === 'app' && styles.sourceApp]}>{song.source === 'app' ? t.inApp : t.inPhone}</Text> : null}
            <Text style={styles.artist} numberOfLines={1}>{song.artist || song.folder || t.noArtist}</Text>
          </View>
        </View>
        {note ? <Text style={styles.note}>{note}</Text> : null}
      </TouchableOpacity>
      {onMore && !choosing ? <IconButton icon="ellipsis-vertical" size={18} color={C.sub} label={`${song.title} ${t.more}`} onPress={() => onMore(song)} /> : null}
    </View>
  );
}

export default React.memo(SongRow);

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingLeft: 20, paddingRight: 6 },
  playing: { backgroundColor: 'rgba(122,53,232,0.18)' },
  picked: { backgroundColor: C.selected },
  choosing: { paddingRight: 20 },
  check: { marginRight: 12 },
  main: { flex: 1, flexDirection: 'row', alignItems: 'center', minHeight: 66 },
  rank: { width: 30, marginLeft: -6, textAlign: 'center', marginRight: 6, fontSize: 15, fontWeight: '700', color: C.accent },
  note: { marginLeft: 10, fontSize: 13, color: C.sub },
  text: { flex: 1, marginLeft: 14 },
  title: { fontSize: 15, fontWeight: '600', color: C.text },
  titlePlaying: { color: C.accent },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  source: { paddingHorizontal: 6, paddingVertical: 1, borderRadius: 5, overflow: 'hidden', fontSize: 11, fontWeight: '700', color: C.sub, backgroundColor: C.cardAlt },
  sourceApp: { color: C.accent, backgroundColor: C.selected },
  artist: { flex: 1, fontSize: 13, color: C.sub },
});
