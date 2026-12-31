import { useEffect, useState, useSyncExternalStore } from 'react';
import Player from 'expo-music-player-module';
import { noteUse } from './usage';

/**
 * 앱 전체에서 하나뿐인 음악 재생기.
 * state = { track: { id, title, artist, art } | null, isPlaying, position, duration, hasNext, shuffle, repeat: 'off' | 'all' | 'one', index, count }
 */
let state = { track: null };
const listeners = new Set();
const set = (next) => {
  state = next;
  listeners.forEach((l) => l());
};
const subscribe = (l) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

Player.addListener('state', set);
Player.addListener('failed', ({ message }) => console.warn('[player]', message));
Player.getState().then(set).catch((error) => console.error('[player]', error));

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

/** 노래 목록을 튼다. index 를 안 주면 처음부터, shuffle 이 true 면 아무 곡에서나 섞어서 */
export const playSongs = (songs, { index, shuffle } = {}) => {
  if (!songs.length) return Promise.resolve();
  noteUse('play');
  const tracks = songs.map(({ id, uri, title, artist, album, art }) => ({ id, uri, title, artist, album, art }));
  return Player.play(tracks, index ?? (shuffle ? null : 0), shuffle ?? null);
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
