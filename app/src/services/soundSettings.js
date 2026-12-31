import { useCallback, useEffect, useState } from 'react';
import { PermissionsAndroid, Platform } from 'react-native';
import Player from 'expo-music-player-module';

const NEARBY = 'android.permission.BLUETOOTH_CONNECT';

/** 어떤 기기가 연결됐는지 알려면 안드로이드 12부터 「근처 기기」 권한이 있어야 한다 */
const askNearby = async () => Platform.Version < 31 || (await PermissionsAndroid.request(NEARBY)) === PermissionsAndroid.RESULTS.GRANTED;

/** 이어폰과 차 설정 { stopOnUnplug, playOnEarphone, playOnCar }. change 는 권한이 없어서 못 켜면 false */
export const useSoundSettings = () => {
  const [settings, setSettings] = useState(null);
  useEffect(() => {
    let open = true;
    (async () => {
      const saved = await Player.getSound();
      // 권한을 나중에 꺼 두었으면 켜져 있어도 되지 않는다
      const allowed = Platform.Version < 31 || (await PermissionsAndroid.check(NEARBY));
      if (open) setSettings(allowed ? saved : { ...saved, playOnEarphone: false, playOnCar: false });
    })().catch((error) => console.error('[soundSettings]', error));
    return () => { open = false; };
  }, []);
  const change = useCallback(async (key, on) => {
    if (on && key !== 'stopOnUnplug' && !(await askNearby())) return false;
    await Player.setSound(key, on);
    setSettings((s) => ({ ...s, [key]: on }));
    return true;
  }, []);
  return [settings, change];
};
