import React, { useEffect, useState } from 'react';
import { View, Text, AppState, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { C } from '../theme';
import { IconButton, PillButton } from './ui';
import { MINI_PLAYER_HEIGHT } from './MiniPlayer';
import { usePlayer } from '../services/player';
import { useLanguage } from '../contexts/LanguageContext';
import { translations } from '../locales/translations';

let show = null;

/** 아래쪽 작은 알림. { title, message, done, actions: [{ title, icon, primary, onPress }], ms } */
export const showSaveToast = (toast) => show?.({ ...toast, key: Date.now() });

/** 앱 맨 위에 한 번만 놓는다. 어느 화면에 있어도 탭 위에 나온다 */
export default function SaveToast() {
  const insets = useSafeAreaInsets();
  const { currentLanguage } = useLanguage();
  const t = translations[currentLanguage] || translations.ko;
  const [toast, setToast] = useState(null);
  const { track } = usePlayer(); // 재생 막대가 있으면 그 위에 띄운다

  useEffect(() => {
    show = setToast;
    return () => { show = null; };
  }, []);

  // 앱을 보고 있을 때부터 시간을 재서, 다른 앱에 있는 동안 사라지지 않게 한다
  useEffect(() => {
    if (!toast) return undefined;
    let timer = null;
    const start = (state) => {
      clearTimeout(timer);
      if (state === 'active') timer = setTimeout(() => setToast(null), toast.ms || 3000);
    };
    start(AppState.currentState);
    const sub = AppState.addEventListener('change', start);
    return () => { clearTimeout(timer); sub.remove(); };
  }, [toast]);

  if (!toast) return null;
  return (
    <View pointerEvents="box-none" style={[styles.wrap, { bottom: insets.bottom + 60 + (track ? MINI_PLAYER_HEIGHT : 0) }]}>
      <View style={styles.card} accessibilityLiveRegion="polite">
        <View style={styles.head}>
          <Ionicons name={toast.done ? 'checkmark-circle' : 'arrow-down-circle-outline'} size={22} color={toast.done ? C.ok : C.accent} />
          <View style={styles.text}>
            <Text style={styles.title}>{toast.title}</Text>
            {toast.message ? <Text style={styles.message} numberOfLines={2}>{toast.message}</Text> : null}
          </View>
          <IconButton icon="close" size={20} color={C.sub} label={t.close} onPress={() => setToast(null)} style={styles.close} />
        </View>
        {toast.actions ? (
          <View style={styles.actions}>
            {toast.actions.map((a) => (
              <PillButton key={a.title} small primary={a.primary} icon={a.icon} title={a.title} style={styles.action} onPress={() => { setToast(null); a.onPress(); }} />
            ))}
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 12, right: 12 },
  card: { padding: 14, borderWidth: 1, borderColor: C.line, borderRadius: 18, backgroundColor: C.cardAlt, elevation: 8 },
  head: { flexDirection: 'row', alignItems: 'center' },
  text: { flex: 1, marginLeft: 10 },
  title: { fontSize: 15, fontWeight: '700', color: C.text },
  message: { marginTop: 2, fontSize: 13, color: C.sub },
  close: { width: 36, height: 36, marginRight: -6 },
  actions: { flexDirection: 'row', gap: 8, marginTop: 12 },
  action: { flex: 1 },
});
