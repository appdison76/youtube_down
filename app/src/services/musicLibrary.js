import { useSyncExternalStore } from 'react';
import { PermissionsAndroid, Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import MediaStoreModule from '../modules/MediaStoreModule';
import { deleteFileWithMetadata, getDownloadedFiles, getKnownNames, getThumbnailCachePath } from './downloadService';
import { setSongName } from './database';
import { getPlays, renameInQueue } from './player';
import { createPlaylistWith, getAllPlaylistSongs, getPlaylists } from './playlistService';
import { plainFileName, songName, videoIdOf } from './songName';

/**
 * 「내 음악」의 노래 목록. 앱에 저장한 것과 폰에 있는 것을 같은 모양으로 모은다.
 * song = { id, uri, title, artist, album, art, artZoom, source: 'app' | 'phone', isVideo, videoId, addedAt, size, playlist_ids, playlistPlace, plays, lastPlayed, copies, file }
 * playlistPlace = { 재생목록 번호: 담은 순서 }, plays = 최근 한 달에 들은 횟수, lastPlayed = 마지막으로 들은 때
 * copies = 같은 노래라서 감춘 것까지 포함한 폰의 파일 주소들, file = 앱에 저장한 파일 정보(getDownloadedFiles)
 */
let state = { ready: false, songs: [], videos: [], playlists: [], permission: null };
const listeners = new Set();
const set = (next) => {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
};
const subscribe = (l) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const useLibrary = () => useSyncExternalStore(subscribe, () => state);

const PERMISSION = Platform.Version >= 33 ? PermissionsAndroid.PERMISSIONS.READ_MEDIA_AUDIO : PermissionsAndroid.PERMISSIONS.READ_EXTERNAL_STORAGE;

/** 폰의 음악을 봐도 되는지 묻는다. 'granted' | 'denied' | 'never_ask_again' */
export const askPhoneMusic = async () => {
  const answer = await PermissionsAndroid.request(PERMISSION);
  if (answer === PermissionsAndroid.RESULTS.GRANTED) await refreshLibrary();
  return answer;
};

// 노래가 아닌 소리와, 앨범이 아니라 폴더 이름일 뿐인 것
const NOT_MUSIC = /(^|\/)(Recordings|Voice Recorder|Call|Samsung Messages|Ringtones|Notifications|Alarms)\/|^음성 (메시지|\d{6})/i;
const unknown = (text) => !text || text === '<unknown>';
const key = (song) => `${song.title}|${song.artist}`.toLowerCase();

/** 유튜브 그림은 위아래에 검은 띠가 있는 것이 있어 그만큼 키워서 자른다 */
const zoomOf = (url) => (/\/(hq|sd)?default\.|\/0\.jpg/.test(url || '') ? 1.36 : 1);

const fromApp = async (file) => ({
  id: file.fileUri,
  uri: file.fileUri,
  title: file.song.title,
  artist: file.song.artist,
  album: '',
  art: (await getThumbnailCachePath(file.videoId)) || file.thumbnail,
  artZoom: zoomOf(file.thumbnail),
  source: 'app',
  isVideo: file.isVideo,
  videoId: file.videoId,
  addedAt: file.downloadedAt,
  size: file.size,
  copies: [],
  file,
});

const fromPhone = (m, knownNames) => {
  const videoId = videoIdOf(m.fileName);
  const album = !unknown(m.album) && m.album !== m.folder.split('/').filter(Boolean).pop() ? m.album : '';
  const name = knownNames.get(videoId) || knownNames.get(m.uri)
    || (unknown(m.artist) ? songName(plainFileName(m.title)) : { title: videoIdOf(`${m.title}.m4a`) ? plainFileName(m.title) : m.title, artist: m.artist });
  return {
    id: m.uri,
    uri: m.uri,
    ...name,
    album,
    // 앨범 그림이 없는 파일이면 화면에서 음표 그림으로 바뀐다
    art: videoId ? `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg` : `content://media/external/audio/albumart/${m.albumId}`,
    artZoom: 1,
    source: 'phone',
    isVideo: false,
    videoId,
    addedAt: m.addedAt,
    size: m.size,
    duration: m.duration,
    copies: [m.uri],
    file: null,
  };
};

const loadPhone = async (knownNames, appSongs) => {
  const list = (await MediaStoreModule.getPhoneMusic())
    .filter((m) => !NOT_MUSIC.test(m.folder) && !NOT_MUSIC.test(m.title || ''))
    .map((m) => fromPhone(m, knownNames))
    .sort((a, b) => (b.videoId ? 1 : 0) - (a.videoId ? 1 : 0) || b.addedAt - a.addedAt);
  const appById = new Map(appSongs.filter((s) => s.videoId).map((s) => [s.videoId, s]));
  const appByName = new Map(appSongs.map((s) => [key(s), s]));
  const seen = new Map();
  return list.filter((song) => {
    const same = appById.get(song.videoId) || appByName.get(key(song)) || seen.get(`${key(song)}|${Math.round(song.duration / 1000)}`);
    if (same) {
      same.copies.push(song.uri);
      return false;
    }
    seen.set(`${key(song)}|${Math.round(song.duration / 1000)}`, song);
    return true;
  });
};

const load = async () => {
  const [files, knownNames, permitted, playlists, inPlaylists, plays] = await Promise.all([
    getDownloadedFiles(), getKnownNames(), PermissionsAndroid.check(PERMISSION), getPlaylists(), getAllPlaylistSongs(),
    getPlays().catch((error) => {
      console.error('[musicLibrary] plays', error);
      return new Map();
    }),
  ]);
  const saved = await Promise.all(files.map(fromApp));
  const appSongs = saved.filter((s) => !s.isVideo);
  let phone = [];
  if (permitted) phone = await loadPhone(knownNames, appSongs).catch((error) => {
    console.error('[musicLibrary] phone music', error);
    return [];
  });
  const songs = [...appSongs, ...phone].sort((a, b) => b.addedAt - a.addedAt);
  const videos = saved.filter((s) => s.isVideo);
  [...songs, ...videos].forEach((song) => {
    song.playlistPlace = inPlaylists.get(song.id) || {};
    song.playlist_ids = Object.keys(song.playlistPlace);
    const heard = plays.get(song.id);
    song.plays = heard?.count || 0;
    song.lastPlayed = heard?.last || 0;
  });
  set({ ready: true, songs, videos, playlists, permission: permitted });
};

let loading = null;
let again = false;
/** 목록을 다시 읽는다. 읽는 중에 또 부르면 끝난 뒤 한 번 더 읽는다 */
export const refreshLibrary = () => {
  if (loading) {
    again = true;
    return loading;
  }
  loading = (async () => {
    do {
      again = false;
      await load().catch((error) => {
        console.error('[musicLibrary]', error);
        set({ ready: true });
      });
    } while (again);
    loading = null;
  })();
  return loading;
};

export const findSong = (id) => state.songs.find((s) => s.id === id) || state.videos.find((s) => s.id === id);

/** 방금 저장한 음악처럼 아직 목록에 없을 수 있는 앱 안의 파일 */
export const findSavedSong = async (fileUri) => {
  if (!findSong(fileUri)) await refreshLibrary();
  return findSong(fileUri);
};

/** 재생목록의 노래를 담은 순서대로 */
export const songsIn = (playlistId, songs) => songs
  .filter((s) => s.playlistPlace[playlistId])
  .sort((a, b) => a.playlistPlace[playlistId] - b.playlistPlace[playlistId]);

export const saveAsPlaylist = async (name, ids) => {
  await createPlaylistWith(name, ids);
  await refreshLibrary();
};

/** 우리 앱에서 보이는 이름만 바꾼다. 앱과 폰에 같은 노래가 있으면 함께 바뀐다 */
export const renameSong = async (song, title, artist) => {
  await setSongName(song.videoId || song.id, title, artist);
  await renameInQueue(song.id, title, artist);
  await refreshLibrary();
};

/** withPhone: 폰의 음악 폴더에 있는 같은 노래도 함께 지운다 */
export const deleteSong = async (song, withPhone) => {
  if (song.source === 'app') {
    await FileSystem.deleteAsync(song.file.fileUri, { idempotent: true });
    await deleteFileWithMetadata(song.file.internalName, song.videoId);
  }
  if (withPhone && song.copies.length) await MediaStoreModule.deletePhoneMusic(song.copies);
  await refreshLibrary();
};
