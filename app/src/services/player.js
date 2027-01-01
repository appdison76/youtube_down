import { useEffect, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import Player from 'expo-music-player-module';
import { noteUse } from './usage';

/**
 * 앱 전체에서 하나뿐인 음악 재생기.
 * sleep = 잠들 때 끄기가 켜져 있으면 { atSongEnd, until }
 * state = { track: { id, title, artist, art } | null, isPlaying, position, duration, hasNext, shuffle, repeat: 'off' | 'all' | 'one', index, count }
 */
let state = { track: null };
const listeners = new Set();
const set = (next) => {
  state = next.sleep ? { ...next, sleep: { ...next.sleep, until: Date.now() + next.sleep.left } } : next;
  listeners.forEach((l) => l());
};
const subscribe = (l) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

Player.addListener('state', set);
Player.addListener('failed', ({ message }) => console.warn('[player]', message));
const sync = () => Player.getState().then(set).catch((error) => console.error('[player]', error));
sync();
// 앱을 보지 않는 동안 홈 화면 위젯에서 틀었을 수 있다
AppState.addEventListener('change', (s) => { if (s === 'active') sync(); });

export const usePlayer = () => useSyncExternalStore(subscribe, () => state);

/** 지금 어디까지 나왔는지(ms). 화면에 보이는 동안만 잰다 */
export const usePosition = () => {
  const { position = 0, isPlaying, track } = usePlayer();
  const [now, setNow] = useState(position);
  useEffect(() => {
    setNow(position);
    if (!isPlaying) return undefined;
    const timer = setInterval(() => Player.getPosition().then(setNow, () => {}), 500);
    return () => clearInterval(timer);
  }, [position, isPlaying, track?.id]);
  return now;
};

/** 저절로 꺼질 때까지 남은 시간(ms). 노래가 끝날 때 꺼지는 것이면 0, 켜져 있지 않으면 null */
export const useSleepLeft = () => {
  const { sleep } = usePlayer();
  const [, again] = useState(0);
  useEffect(() => {
    if (!sleep || sleep.atSongEnd) return undefined;
    const timer = setInterval(() => again((n) => n + 1), 5000);
    return () => clearInterval(timer);
  }, [sleep]);
  if (!sleep) return null;
  return sleep.atSongEnd ? 0 : Math.max(1, sleep.until - Date.now());
};

const toTrack = ({ id, uri, title, artist, album, art, artZoom }) => ({ id, uri, title, artist, album, art, artZoom });

/** 노래 목록을 튼다. index 를 안 주면 처음부터, shuffle 이 true 면 아무 곡에서나 섞어서 */
export const playSongs = (songs, { index, shuffle } = {}) => {
  if (!songs.length) return Promise.resolve();
  noteUse('play');
  return Player.play(songs.map(toTrack), index ?? (shuffle ? null : 0), shuffle ?? null);
};

/** 영상을 앱 안에서 튼다. 이전·다음은 videos 순서대로. 듣던 노래는 멈춘다 */
export const playVideo = (video, videos = []) => {
  noteUse('play');
  const list = videos.some((v) => v.uri === video.uri) ? videos : [video];
  return Player.openVideos(list.map(({ uri, title }) => ({ uri, title: title || '' })), list.findIndex((v) => v.uri === video.uri));
};

export const togglePlay = () => Player.toggle();
export const pausePlayer = () => { Player.pause().catch(() => {}); };
export const nextSong = () => Player.next();
export const previousSong = () => Player.previous();
export const seekTo = (ms) => Player.seekTo(ms);
export const jumpTo = (index) => Player.jumpTo(index);
export const toggleShuffle = () => Player.toggleShuffle();
export const nextRepeat = () => Player.nextRepeat();
export const stopPlayer = () => Player.stop();
export const removeFromPlayer = (id) => Player.remove(id);
export const getQueue = () => Player.getQueue();
/** 나올 순서에서 from 번째를 to 번째로. 바뀐 목록을 돌려준다 */
export const moveInQueue = (from, to) => Player.move(from, to);
export const removeFromQueue = (index) => Player.removeAt(index);
/** 지금 노래 바로 다음(next)이나 맨 뒤에 넣는다. 듣던 노래가 없으면 바로 튼다 */
export const addToQueue = (song, next) => (state.track ? Player.insert(toTrack(song), next) : playSongs([song]));
/** 여러 곡을 맨 뒤에. 듣던 노래가 없으면 그 곡들을 처음부터 튼다 */
export const addAllToQueue = async (songs) => {
  if (!state.track) return playSongs(songs);
  for (const song of songs) await Player.insert(toTrack(song), false);
  return undefined;
};
export const renameInQueue = (id, title, artist) => Player.rename(id, title, artist);
/** 들은 기록. 노래 번호 → { count: 최근 한 달에 들은 횟수, last: 마지막으로 들은 때 } */
export const getPlays = async () => new Map((await Player.getPlays()).map((p) => [p.id, p]));
/** 홈 화면에 위젯을 넣는 창. find = 「이 노래 뭐지?」 위젯. 띄우지 못하면 false */
export const addWidget = (find) => Player.addWidget(find);
/** 「이 노래 뭐지?」 위젯을 누르면 부른다. 앱이 꺼져 있다가 그 위젯으로 켜졌을 때도 */
export const onFindWidget = (work) => {
  // 마이크는 화면이 앞에 나온 뒤에야 켤 수 있다
  const whenActive = (then) => {
    if (AppState.currentState === 'active') return then();
    const wait = AppState.addEventListener('change', (s) => {
      if (s !== 'active') return;
      wait.remove();
      then();
    });
    return undefined;
  };
  const ask = () => Player.takeFindRequest().then((yes) => { if (yes) whenActive(work); }, () => {});
  ask();
  const sub = Player.addListener('find', ask);
  return () => sub.remove();
};
/** 몇 분 뒤에 끌지. 0 = 지금 노래가 끝나면, null = 끄지 않음 */
export const setSleep = (minutes) => Player.setSleep(minutes);
