import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

/**
 * 콘솔(북마크 운영 콘솔 → 다른 앱 → 멜로디스냅)에서 정한 값.
 * 앱을 켤 때 한 번 받아 폰에 남겨 둔다. 서버가 안 되면 마지막에 받은 값, 그것도 없으면 아래 기본값을 쓴다.
 */
export const APP_CLIENT = 'pro';
const BASE = 'https://modubookmark.com/v1/apps/melody';
const SAVED_KEY = '@remote:settings';
const DISMISSED_KEY = '@remote:noticeDismissed';
const TIMEOUT_MS = 6000;

const DEFAULTS = {
  ads: { open: true, freeDays: 3, intervalHours: 24, inline: true, listEvery: 3 },
  review: { on: true, finds: 5 },
  notice: { enabled: false, text: '', textEn: '', linkUrl: null, startAt: null, endAt: null, id: '' },
};

// 값이 빠졌거나 이상하면 그 칸만 기본값으로
const bool = (v, d) => (typeof v === 'boolean' ? v : d);
const num = (v, min, max, d) => (Number.isInteger(v) && v >= min && v <= max ? v : d);
const str = (v) => (typeof v === 'string' ? v : '');
const clean = (raw) => {
  const { ads = {}, review = {}, notice = {} } = raw || {};
  const D = DEFAULTS;
  return {
    ads: {
      open: bool(ads?.open, D.ads.open),
      freeDays: num(ads?.freeDays, 0, 60, D.ads.freeDays),
      intervalHours: num(ads?.intervalHours, 1, 720, D.ads.intervalHours),
      inline: bool(ads?.inline, D.ads.inline),
      listEvery: num(ads?.listEvery, 2, 20, D.ads.listEvery),
    },
    review: { on: bool(review?.on, D.review.on), finds: num(review?.finds, 2, 100, D.review.finds) },
    notice: {
      enabled: bool(notice?.enabled, false),
      text: str(notice?.text),
      textEn: str(notice?.textEn),
      linkUrl: str(notice?.linkUrl) || null,
      startAt: str(notice?.startAt) || null,
      endAt: str(notice?.endAt) || null,
      id: str(notice?.id),
    },
  };
};

let state = { settings: DEFAULTS, dismissed: null };
const listeners = new Set();
const update = (next) => {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
};
const subscribe = (l) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

const loadSaved = async () => {
  try {
    const [saved, dismissed] = await Promise.all([AsyncStorage.getItem(SAVED_KEY), AsyncStorage.getItem(DISMISSED_KEY)]);
    update({ dismissed, ...(saved ? { settings: clean(JSON.parse(saved)) } : {}) });
  } catch (_) {}
};

const refresh = async () => {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${BASE}/settings`, { signal: ctrl.signal });
    if (!res.ok) return;
    const mine = (await res.json())?.settings?.[APP_CLIENT];
    if (!mine) return;
    const settings = clean(mine);
    update({ settings });
    await AsyncStorage.setItem(SAVED_KEY, JSON.stringify(settings));
  } catch (_) {
    // 인터넷이 없거나 서버가 안 되면 남겨 둔 값 그대로
  } finally {
    clearTimeout(timer);
  }
};

let saved = null;
let fresh = null;
/** 앱을 켤 때 한 번. 여러 번 불러도 한 번만 받는다 */
export const startRemoteSettings = () => {
  if (!saved) {
    saved = loadSaved();
    fresh = saved.then(refresh);
  }
  return saved;
};

/** 새 값을 잠깐 기다렸다가(늦으면 남겨 둔 값으로) 설정을 준다 */
export const getRemoteSettings = async (waitMs = 1500) => {
  await startRemoteSettings();
  await Promise.race([fresh, new Promise((r) => setTimeout(r, waitMs))]);
  return state.settings;
};

export const useRemoteSettings = () => useSyncExternalStore(subscribe, () => state).settings;

/** 지금 보여 줄 공지 문구. 없으면 null */
export const useNotice = (language) => {
  const { settings, dismissed } = useSyncExternalStore(subscribe, () => state);
  const n = settings.notice;
  const text = language === 'ko' ? n.text : n.textEn;
  const now = Date.now();
  if (!n.enabled || !text || n.id === dismissed) return null;
  if (n.startAt && Date.parse(n.startAt) > now) return null;
  if (n.endAt && Date.parse(n.endAt) <= now) return null;
  return { id: n.id, text, linkUrl: n.linkUrl };
};

export const dismissNotice = (id) => {
  update({ dismissed: id });
  AsyncStorage.setItem(DISMISSED_KEY, id).catch(() => {});
};

/**
 * 노래 찾기를 몇 번 했는지 횟수만 센다. 노래 제목, 검색어 같은 내용은 보내지 않는다.
 * name: find-start(누름) · find-ok(찾음) · find-fail(못 찾음) · find-stop(직접 중지)
 * 한 번 누른 것은 찾음, 못 찾음, 중지 가운데 하나로만 센다.
 */
let searching = false;
export const countUse = (name) => {
  const isStart = name === 'find-start';
  if (!isStart && !searching) return;
  searching = isStart;
  fetch(`${BASE}/count`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client: APP_CLIENT, name }),
  }).catch(() => {});
};
