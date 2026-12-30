import React, { useEffect, useState } from 'react';
import { BackHandler, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { C } from '../theme';
import { PillButton, Screen } from './ui';
import { useLanguage } from '../contexts/LanguageContext';
import { translations } from '../locales/translations';
import { startUpdate, useRequiredUpdate } from '../services/updateCheck';

/** 꼭 업데이트해야 할 때 앱 전체를 덮는 화면. 앱 맨 위에 한 번만 놓는다 */
export default function UpdateRequired() {
  const update = useRequiredUpdate();
  const { currentLanguage } = useLanguage();
  const t = translations[currentLanguage] || translations.ko;
  const [busy, setBusy] = useState(false);

  // 가려진 화면이 뒤로 가지 않게, 뒤로 버튼은 앱을 나간다
  useEffect(() => {
    if (!update) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      BackHandler.exitApp();
      return true;
    });
    return () => sub.remove();
  }, [update]);

  if (!update) return null;

  const onUpdate = async () => {
    setBusy(true);
    try {
      await startUpdate();
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.cover} accessibilityViewIsModal>
      <Screen>
        <View style={styles.body}>
          <Ionicons name="arrow-up-circle-outline" size={68} color={C.accent} />
          <Text style={styles.title}>{t.updateTitle}</Text>
          <Text style={styles.text}>{(currentLanguage === 'ko' && update.message) || t.updateMessage}</Text>
          <Text style={styles.sub}>{t.updateKeep}</Text>
          <PillButton primary title={t.updateButton} onPress={onUpdate} disabled={busy} style={styles.button} />
        </View>
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  cover: { ...StyleSheet.absoluteFillObject, zIndex: 100, elevation: 100, backgroundColor: C.bg },
  body: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 },
  title: { fontSize: 21, fontWeight: '700', color: C.text, marginTop: 16, marginBottom: 10, textAlign: 'center' },
  text: { fontSize: 15, lineHeight: 22, color: C.sub, textAlign: 'center' },
  sub: { fontSize: 13, lineHeight: 19, color: C.sub, textAlign: 'center', marginTop: 8 },
  button: { marginTop: 28, minWidth: 200 },
});
