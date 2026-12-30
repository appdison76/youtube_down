import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { APP_CLIENT, BASE } from './remoteSettings';

/**
 * 사용 통계. 콘솔(다른 앱 → 멜로디스냅 → 사용 통계)이 보여 준다.
 * 그날 처음 한 일의 이름만 보낸다. 노래 제목, 검색어, 링크 같은 내용은 보내지 않는다.
 * 폰은 앱이 스스로 만든 아무 뜻 없는 번호로만 구분한다.
 */
const KEY = '@usage:state';
const WAIT_MS = 3000;
const TIMEOUT_MS = 8000;

/** 서버와 같은 한국 날짜 */
const today = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const newId = () => Array.from({ length: 32 }, () => Math.floor(Math.random() * 36).toString(36)).join('');

const post = async (path, body) => {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${BASE}/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ client: APP_CLIENT, ...body }),
      signal: ctrl.signal,
    });
    return res.ok;
  } finally {
    clearTimeout(timer);
  }
};

// 앱이 다른 값을 남기기 전에 먼저 본다. 남은 값이 하나도 없으면 새로 깐 사람이다
const loading = (async () => {
  const keys = await AsyncStorage.getAllKeys();
  const saved = keys.includes(KEY) ? JSON.parse(await AsyncStorage.getItem(KEY)) : null;
  // sent = day 에 서버가 받은 이름
  return saved?.id ? saved : { id: newId(), fresh: keys.length === 0, day: '', sent: [] };
})().catch(() => null);

const waiting = new Set();
let timer = null;
let sending = false;

const send = async () => {
  timer = null;
  const state = await loading;
  if (!state || sending || !waiting.size) return;
  const day = today();
  if (state.day !== day) Object.assign(state, { day, sent: [] });
  const names = [...waiting].filter((n) => !state.sent.includes(n));
  waiting.clear();
  if (!names.length) return;
  sending = true;
  try {
    // 번호를 먼저 남겨야, 보낸 뒤 앱이 꺼져도 다음에 같은 사람으로 센다
    await AsyncStorage.setItem(KEY, JSON.stringify(state));
    const ok = await post('usage', { id: state.id, version: Constants.expoConfig?.version, fresh: state.fresh, names });
    if (!ok) throw new Error('서버가 받지 않음');
    state.sent.push(...names);
    await AsyncStorage.setItem(KEY, JSON.stringify(state));
  } catch (_) {
    names.forEach((n) => waiting.add(n)); // 다음에 무언가 할 때 함께 다시 보낸다
  } finally {
    sending = false;
  }
};

/** 한 일을 적는다. 이름은 서버 melodyUsage.ts 의 FEATURES 와 같게 */
export const noteUse = (name) => {
  waiting.add(name);
  timer ??= setTimeout(send, WAIT_MS);
};

/** 앱을 켤 때 한 번. 켜 둔 채 날이 바뀌어도 세도록 돌아올 때마다 적는다 */
export const startUsage = () => {
  noteUse('open');
  const sub = AppState.addEventListener('change', (s) => {
    if (s === 'active') noteUse('open');
  });
  return () => sub.remove();
};

/**
 * 노래 찾기를 몇 번 했는지 횟수를 센다.
 * name: find-start(누름) · find-ok(찾음) · find-fail(못 찾음) · find-stop(직접 중지)
 * 한 번 누른 것은 찾음, 못 찾음, 중지 가운데 하나로만 센다. similar = 「비슷한 노래」로 찾음
 */
let searching = false;
export const countUse = (name, similar = false) => {
  const isStart = name === 'find-start';
  if (!isStart && !searching) return;
  searching = isStart;
  post('count', { name }).catch(() => {});
  if (similar) post('count', { name: 'find-similar' }).catch(() => {});
  if (isStart) noteUse('find');
  else if (name === 'find-ok') noteUse('ok');
};
