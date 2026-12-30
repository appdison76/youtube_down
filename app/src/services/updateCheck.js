import { useSyncExternalStore } from 'react';
import { Linking } from 'react-native';
import Constants from 'expo-constants';

/**
 * 강제 업데이트 확인. 앱을 켤 때는 늘, 다시 앞으로 올 때는 마지막 확인 후 10분이 지났을 때 확인한다.
 * 업데이트가 필요한 상태면 돌아올 때마다 다시 확인한다(기준을 내렸으면 풀린다).
 */
const VERSION_URL = 'https://melodysnap-app.mediacommercelab.com/install-page/version.json';
const CHECK_GAP_MS = 10 * 60_000;
const TIMEOUT_MS = 8000;

let required = null; // 업데이트가 필요하면 { message, updateUrl }
let shown = null; // 화면에 보이는 값. 노래를 듣는 중이면 다음에 돌아올 때까지 미룬다
let listening = false;
let checkedAt = 0;
let running = null;
const listeners = new Set();
const subscribe = (l) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const show = (next) => {
  if (shown === next) return;
  shown = next;
  listeners.forEach((l) => l());
};

/** 노래를 듣는 중인지 알려 준다. 듣는 중에는 업데이트 화면으로 가리지 않는다 */
export const setListening = (on) => {
  listening = on;
};

export const useRequiredUpdate = () => useSyncExternalStore(subscribe, () => shown);

const isOlder = (a, b) => {
  const x = String(a).split('.').map(Number);
  const y = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d < 0;
  }
  return false;
};

const runCheck = async () => {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${VERSION_URL}?t=${Date.now()}`, {
      signal: ctrl.signal,
      headers: { 'Cache-Control': 'no-cache', Accept: 'application/json', 'User-Agent': 'MelodySnap-App/1.0' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const info = await res.json();
    checkedAt = Date.now();
    const current = Constants.expoConfig?.version;
    const needed = !!(current && info.minVersion && info.updateUrl && isOlder(current, info.minVersion));
    required = needed ? { message: info.message || null, updateUrl: info.updateUrl } : null;
    console.log('[UpdateCheck] current', current, 'min', info.minVersion, 'required', needed, 'listening', listening);
  } catch (e) {
    // 인터넷이 없거나 서버가 안 되면 앱은 그대로 쓰게 둔다. 다음에 돌아올 때 다시 확인한다
    console.warn('[UpdateCheck] failed', e?.message || e);
  } finally {
    clearTimeout(timer);
  }
  if (!required) show(null);
  else if (!listening) show(required);
};

/** 앱을 켤 때(launch)와 다시 앞으로 올 때 부른다. 업데이트가 필요하면 true */
export const checkUpdate = async (launch = false) => {
  if (launch || required || Date.now() - checkedAt >= CHECK_GAP_MS) {
    running ??= runCheck().finally(() => {
      running = null;
    });
    await running;
  }
  return !!required;
};

/** 설치 페이지를 연다 */
export const startUpdate = async () => {
  if (required) await Linking.openURL(required.updateUrl).catch(() => {});
};
