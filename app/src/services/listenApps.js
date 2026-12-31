import AsyncStorage from '@react-native-async-storage/async-storage';
import { Linking } from 'react-native';
import { getApplicationIconAsync } from 'expo-intent-launcher';
import { useSyncExternalStore } from 'react';
import MediaStoreModule from '../modules/MediaStoreModule';
import { noteUse } from './usage';

/**
 * 찾은 노래를 어느 앱에서 들을지. 고른 앱은 폰에 남겨 두고 다음부터 「재생」이 그 앱으로 열린다.
 * 새 앱을 더할 때는 AndroidManifest.xml 의 <queries> 에도 패키지를 적어야 깔렸는지 보인다.
 */
const KEY = '@listen:app';
const VIEW = 'android.intent.action.VIEW';
const words = ({ title, artist }) => [title, artist].filter(Boolean).join(' ').trim();
const enc = encodeURIComponent;

const youtubeUrl = (song) =>
  song.videoId ? `https://www.youtube.com/watch?v=${song.videoId}` : `https://www.youtube.com/results?search_query=${enc(words(song))}`;

export const LISTEN_APPS = [
  { id: 'youtube', pkg: 'com.google.android.youtube', name: 'appYoutube', url: youtubeUrl },
  {
    id: 'ytmusic',
    pkg: 'com.google.android.apps.youtube.music',
    name: 'appYoutubeMusic',
    url: (song) => (song.videoId ? `https://music.youtube.com/watch?v=${song.videoId}` : `https://music.youtube.com/search?q=${enc(words(song))}`),
  },
  { id: 'melon', pkg: 'com.iloen.melon', name: 'appMelon', search: true },
  { id: 'spotify', pkg: 'com.spotify.music', name: 'appSpotify', url: (song) => `spotify:search:${enc(words(song))}` },
];
const YOUTUBE = LISTEN_APPS[0];

let state = { appId: 'youtube', icons: null }; // icons: 깔린 앱만 { id: 아이콘 그림 }
const listeners = new Set();
const update = (next) => {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
};
const subscribe = (l) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

const saved = AsyncStorage.getItem(KEY)
  .then((id) => { if (LISTEN_APPS.some((a) => a.id === id)) update({ appId: id }); })
  .catch(() => {});

/** 깔린 앱을 다시 본다(앱을 새로 깔았거나 지웠을 수 있다) */
export const refreshListenApps = async () => {
  const icons = {};
  await Promise.all([saved, ...LISTEN_APPS.map(async ({ id, pkg }) => {
    try { icons[id] = await getApplicationIconAsync(pkg); } catch (_) {} // 깔려 있지 않으면 오류가 난다
  })]);
  update({ icons });
};

/** { current: 지금 쓰는 앱, apps: 고를 수 있는 앱 } */
export const useListenApps = () => {
  const { appId, icons } = useSyncExternalStore(subscribe, () => state);
  const apps = LISTEN_APPS.filter((a) => a === YOUTUBE || (icons && a.id in icons)).map((a) => ({ ...a, icon: icons?.[a.id] || null }));
  return { current: apps.find((a) => a.id === appId) || apps[0], apps };
};

export const chooseListenApp = (id) => {
  update({ appId: id });
  AsyncStorage.setItem(KEY, id).catch(() => {});
};

/** 고른 앱이 유튜브 영상 번호 없이도 노래를 여는지 */
export const needsVideo = async () => {
  await saved;
  return state.appId === 'youtube' || state.appId === 'ytmusic';
};

/** 고른 앱에서 노래를 연다. song = { title, artist, videoId }. 그 앱이 못 열면 유튜브로 연다 */
export const listenTo = async (song) => {
  await saved;
  noteUse('listen');
  const app = LISTEN_APPS.find((a) => a.id === state.appId) || YOUTUBE;
  if (app !== YOUTUBE) {
    try {
      if (app.search) await MediaStoreModule.searchInApp(app.pkg, song.title || '', song.artist || '');
      else await MediaStoreModule.openInApp(app.pkg, VIEW, app.url(song), null);
      return;
    } catch (error) {
      console.warn('[listenApps]', app.id, error?.message || error);
    }
  }
  await Linking.openURL(youtubeUrl(song));
};
