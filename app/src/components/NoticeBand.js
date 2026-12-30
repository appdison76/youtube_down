import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Linking } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useLanguage } from '../contexts/LanguageContext';
import { translations } from '../locales/translations';
import { useNotice, dismissNotice } from '../services/remoteSettings';
import { C } from '../theme';

/** 콘솔의 「누르면 갈 곳」과 같은 이름 */
const SCREENS = { 'app:found': 'FoundSongs', 'app:favorites': 'Favorites', 'app:search': 'VideoSearch' };

/** 콘솔에서 켜는 공지 한 줄. ✕를 누르면 같은 공지는 다시 안 나온다 */
export default function NoticeBand() {
  const navigation = useNavigation();
  const { currentLanguage } = useLanguage();
  const t = translations[currentLanguage] || translations.ko;
  const notice = useNotice(currentLanguage);
  if (!notice) return null;

  const screen = SCREENS[notice.linkUrl];
  const isWeb = !!notice.linkUrl && notice.linkUrl.startsWith('https://');
  const open = () => {
    if (screen) navigation.navigate(screen);
    else if (isWeb) Linking.openURL(notice.linkUrl).catch(() => {});
  };

  return (
    <View style={styles.band}>
      <TouchableOpacity style={styles.body} onPress={open} disabled={!screen && !isWeb} activeOpacity={0.7}>
        <Ionicons name="megaphone-outline" size={18} color={C.accent} />
        <Text style={styles.text}>{notice.text}</Text>
        {screen || isWeb ? <Ionicons name="chevron-forward" size={16} color={C.accent} /> : null}
      </TouchableOpacity>
      <TouchableOpacity style={styles.close} onPress={() => dismissNotice(notice.id)} accessibilityRole="button" accessibilityLabel={t.close || t.cancel}>
        <Ionicons name="close" size={18} color={C.sub} />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  band: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch', backgroundColor: C.selected, borderRadius: 14, marginBottom: 12 },
  body: { flex: 1, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 10, paddingLeft: 14 },
  text: { flex: 1, color: C.text, fontSize: 14, lineHeight: 20 },
  close: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
});
