import React, { useState } from 'react';
import { Alert } from 'react-native';
import GroupSheet from './GroupSheet';
import { PickBar } from './PickHeader';
import { showSaveToast } from './SaveToast';
import { C } from '../theme';
import { addSongsToPlaylists, deleteSongs, refreshLibrary, songsIn, takeOutOfPlaylist, useLibrary } from '../services/musicLibrary';
import { addAllToQueue, playSongs, playVideo, usePlayer } from '../services/player';
import { createPlaylist } from '../services/playlistService';
import { noteUse } from '../services/usage';

/** 영상을 화면으로 본다. 이전·다음은 videos 순서대로 */
export const watch = async (video, videos, t) => {
  try {
    await playVideo(video, videos);
  } catch (error) {
    console.error('[SongPickBar] video', error);
    Alert.alert(t.error, t.cannotPlayFile.replace('{error}', error?.message || t.unknownError));
  }
};

/** 고른 노래나 영상으로 할 일: 이것만 듣기(영상뿐이면 보기와 소리만 듣기), 재생목록에 담기, 듣던 것 뒤이어 듣기, 지우기. 재생목록 화면(playlistId)에서는 지우는 대신 목록에서만 뺀다 */
export default function SongPickBar({ pick, playlistId, t, style }) {
  const { songs, videos, playlists } = useLibrary();
  const [adding, setAdding] = useState(false);
  const { track } = usePlayer();
  const { items } = pick;
  const all = [...songs, ...videos];

  const add = async (ids) => {
    try {
      await addSongsToPlaylists(items, ids);
      pick.stop();
      showSaveToast({ title: t.addedMany.replace('{n}', items.length), done: true });
    } catch (error) {
      console.error('[SongPickBar] add', error);
      Alert.alert(t.error, t.playlistGroupAssignError);
    }
  };

  const watching = items.length > 0 && items.every((s) => s.isVideo);
  const watchPicked = () => {
    pick.stop();
    watch(items[0], items, t);
  };
  const play = async () => {
    pick.stop();
    try {
      await playSongs(items, { shuffle: false });
    } catch (error) {
      console.error('[SongPickBar] play', error);
      Alert.alert(t.error, t.unknownError);
    }
  };

  const enqueue = async () => {
    pick.stop();
    try {
      await addAllToQueue(items);
      showSaveToast({ title: t.addedLast, message: t.songCount.replace('{n}', items.length), done: true });
    } catch (error) {
      console.error('[SongPickBar] queue', error);
      Alert.alert(t.error, t.unknownError);
    }
  };

  const remove = (withPhone) => async () => {
    pick.stop();
    try {
      await deleteSongs(items, withPhone);
    } catch (error) {
      console.error('[SongPickBar] delete', error);
      Alert.alert(t.error, t.deleteFileError);
      refreshLibrary();
    }
  };

  const takeOut = async () => {
    pick.stop();
    try {
      await takeOutOfPlaylist(items, playlistId);
      showSaveToast({ title: t.takenOut.replace('{n}', items.length), done: true });
    } catch (error) {
      console.error('[SongPickBar] take out', error);
      Alert.alert(t.error, t.unknownError);
    }
  };

  const askDelete = () => {
    const title = t.deleteMany.replace('{n}', items.length);
    const cancel = { text: t.cancel, style: 'cancel' };
    // 앱과 폰에 다 있는 것이 섞여 있을 때만 어디까지 지울지 묻는다. 폰에만 있는 것을 골랐으면 그것은 폰에서 지운다
    if (items.every((s) => s.source === 'app') && items.some((s) => s.copies.length)) {
      Alert.alert(title, `${t.deleteManyPhone} ${t.deleteForever}`, [
        cancel,
        { text: t.deleteAppOnly, onPress: remove(false) },
        { text: t.deleteBoth, style: 'destructive', onPress: remove(true) },
      ]);
    } else {
      const both = items.some((s) => s.source === 'app' && s.copies.length);
      Alert.alert(title, `${both ? `${t.deleteManyPhone} ` : ''}${t.deleteForever}`, [cancel, { text: both ? t.deleteBoth : t.delete, style: 'destructive', onPress: remove(true) }]);
    }
  };

  return (
    <>
      <PickBar
        style={style}
        disabled={!items.length}
        actions={[
          watching && { icon: 'videocam', label: t.watchPicked, main: true, onPress: watchPicked },
          { icon: watching ? 'headset-outline' : 'play', label: watching ? t.soundOnly : t.playPicked, main: !watching, onPress: play },
          { icon: 'add-circle-outline', label: t.addToPlaylist, onPress: () => setAdding(true) },
          !watching && track && { icon: 'list-outline', label: t.playAfter, onPress: enqueue },
          playlistId ? { icon: 'remove-circle-outline', label: t.takeOut, onPress: takeOut } : { icon: 'trash-outline', label: t.delete, color: C.danger, onPress: askDelete },
        ].filter(Boolean)}
      />
      <GroupSheet
        visible={adding}
        title={t.askPlaylist}
        note={t.pickedCount.replace('{n}', items.length)}
        groups={playlists.map((p) => ({ id: p.playlist_id, name: p.playlist_name, count: songsIn(p.playlist_id, all).length }))}
        newLabel={t.newPlaylist}
        placeholder={t.newPlaylistName}
        button={t.addMany.replace('{n}', items.length)}
        t={t}
        onCreate={async (name) => {
          noteUse('playlist');
          return createPlaylist(name);
        }}
        onSave={add}
        onClose={() => setAdding(false)}
      />
    </>
  );
}
