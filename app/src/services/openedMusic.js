import * as FileSystem from 'expo-file-system/legacy';
import Player from 'expo-music-player-module';
import { setSongName } from './database';
import { keepDownloadedFile } from './downloadService';
import { findSameFile, refreshLibrary } from './musicLibrary';
import { playSongs } from './player';
import { plainFileName, songName } from './songName';

/** 다른 앱에서 열거나 공유해서 틀었지만 아직 「내 음악」에 넣지 않은 노래인지 */
export const isOpened = (id) => /\/open_\d+_\d+\.\w+$/.test(id || '');

const toSong = (file) => {
  const plain = plainFileName((file.fileName || '').replace(/\.[^.]+$/, '')) || 'Music';
  const name = file.title ? { title: file.title, artist: file.artist || '' } : songName(plain, file.artist || '');
  return { id: file.uri, uri: file.uri, ...name, album: file.album || '', art: file.art, artZoom: 1 };
};

/** 음악을 보내 오면 튼다. 앱이 꺼져 있다가 그 음악으로 켜졌을 때도. onPlay = 틀었을 때, onFail = 열 수 없는 파일일 때 */
export const onOpenedMusic = (onPlay, onFail) => {
  const ask = async () => {
    try {
      const files = await Player.takeOpened();
      if (!files) return;
      if (!files.length) return onFail();
      await refreshLibrary();
      // 이미 「내 음악」에 있는 노래면 그것을 튼다
      await playSongs(files.map((f) => findSameFile(f.size) || toSong(f)));
      onPlay();
    } catch (error) {
      console.error('[openedMusic]', error);
      onFail();
    }
  };
  ask();
  const sub = Player.addListener('open', ask);
  return () => sub.remove();
};

/** 「내 음악」에 넣는다. 파일은 이미 앱 안에 있어서 듣던 노래가 끊기지 않는다 */
export const keepOpened = async ({ id, title, artist, art }) => {
  const info = await FileSystem.getInfoAsync(id);
  if (!info.exists) throw new Error('파일이 없음');
  await setSongName(id, title, artist || '');
  await keepDownloadedFile(id, { title, author: artist || '', thumbnail: art || null });
  await refreshLibrary();
};
