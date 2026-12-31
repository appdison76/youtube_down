import { useSyncExternalStore } from 'react';
import Player from 'expo-music-player-module';

/** 음색. state = { name: 고른 것, own: 직접 맞춘 다섯 값(데시벨, 아주 낮은 소리부터) } */
export const TONES = ['normal', 'bass', 'voice', 'bright', 'soft'];
export const OWN_MAX = 10;

let state = { name: 'normal', own: [0, 0, 0, 0, 0] };
const listeners = new Set();
const set = (next) => {
  state = next;
  listeners.forEach((l) => l());
};
const subscribe = (l) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const failed = (error) => console.error('[tone]', error);
Player.getTone().then(set).catch(failed);

export const useTone = () => useSyncExternalStore(subscribe, () => state);

/** 고르면 나오고 있는 소리가 바로 바뀐다. own 을 주면 직접 맞춘 값도 바꾼다 */
export const setTone = (name, own = null) => {
  set({ name, own: own || state.own });
  return Player.setTone(name, own).catch(failed);
};

/** 번역 이름: toneBass 등. 뒤에 Hint 를 붙이면 설명 */
export const toneKey = (name) => `tone${name[0].toUpperCase()}${name.slice(1)}`;
