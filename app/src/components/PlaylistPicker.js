import React from 'react';
import { Alert } from 'react-native';
import PinSelectorModal from './PinSelectorModal';
import { findSong, refreshLibrary, useLibrary } from '../services/musicLibrary';
import { assignFileToPlaylist, createPlaylist } from '../services/playlistService';
import { noteUse } from '../services/usage';

/** 노래를 재생목록에 담거나 뺀다. 누르는 즉시 저장된다. song 이 없으면 닫혀 있다 */
export default function PlaylistPicker({ song, t, onClose }) {
  const { playlists } = useLibrary();
  const ids = (song && findSong(song.id)?.playlist_ids) || [];

  const save = async (playlistIds, names) => {
    try {
      await assignFileToPlaylist(song.id, playlistIds.map((id) => ({ playlist_id: id, playlist_name: names.get(id) })));
      await refreshLibrary();
    } catch (error) {
      console.error('[PlaylistPicker]', error);
      Alert.alert(t.error, t.playlistGroupAssignError);
    }
  };
  const names = new Map(playlists.map((p) => [p.playlist_id, p.playlist_name]));

  return (
    <PinSelectorModal
      visible={!!song}
      onClose={onClose}
      pins={playlists.map((p) => ({ pin_id: p.playlist_id, pin_name: p.playlist_name }))}
      currentPinIds={ids}
      onPinSelect={(id, selected) => save(selected ? [...ids, id] : ids.filter((x) => x !== id), names)}
      onPinCreate={async (name) => {
        noteUse('playlist');
        const id = await createPlaylist(name);
        await save([...ids, id], new Map(names).set(id, name));
      }}
      labelType="playlist"
    />
  );
}
