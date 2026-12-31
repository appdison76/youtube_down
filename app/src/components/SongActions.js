import React, { useEffect, useState } from 'react';
import { View, Text, Image, Modal, Pressable, TouchableOpacity, Alert, AppState, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { C } from '../theme';
import { useLanguage } from '../contexts/LanguageContext';
import { translations } from '../locales/translations';
import { useListenApps, refreshListenApps, chooseListenApp, listenTo } from '../services/listenApps';
import { isForeignSong, openLyrics } from '../services/lyrics';
import { shareSong } from '../services/shareSong';

/** 찾은 노래 아래 버튼 줄: 듣는 앱, 공유, 가사, 가사 해석. song = { title, artist, videoId } */
export default function SongActions({ song, style }) {
  const insets = useSafeAreaInsets();
  const { currentLanguage } = useLanguage();
  const t = translations[currentLanguage] || translations.ko;
  const { current, apps } = useListenApps();
  const [choosing, setChoosing] = useState(false);

  useEffect(() => {
    refreshListenApps();
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') refreshListenApps(); });
    return () => sub.remove();
  }, []);

  const run = (work) => async () => {
    try {
      await work();
    } catch (error) {
      console.error('[SongActions]', error);
      Alert.alert(t.error, t.cannotOpenVideo);
    }
  };

  const choose = (id) => run(async () => {
    setChoosing(false);
    chooseListenApp(id);
    await listenTo(song);
  });

  const items = [
    { icon: 'musical-notes-outline', label: `${t[current.name]} ▾`, a11y: `${t.listenWhere} ${t[current.name]}`, onPress: () => setChoosing(true) },
    { icon: 'share-social-outline', label: t.share, onPress: run(() => shareSong(song, t)) },
    { icon: 'document-text-outline', label: t.lyrics, onPress: run(() => openLyrics(song, currentLanguage)) },
    isForeignSong(song, currentLanguage) && { icon: 'language-outline', label: t.lyricsTranslated, onPress: run(() => openLyrics(song, currentLanguage, true)) },
  ].filter(Boolean);

  return (
    <View style={[styles.row, style]}>
      {items.map((it) => (
        <TouchableOpacity key={it.icon} style={styles.button} onPress={it.onPress} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={it.a11y || it.label}>
          <Ionicons name={it.icon} size={20} color={C.text} />
          <Text style={styles.label} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{it.label}</Text>
        </TouchableOpacity>
      ))}

      <Modal visible={choosing} transparent statusBarTranslucent navigationBarTranslucent animationType="slide" onRequestClose={() => setChoosing(false)}>
        <View style={styles.back}>
          <Pressable style={styles.fill} onPress={() => setChoosing(false)} accessibilityLabel={t.cancel} />
          <View style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}>
            <Text style={styles.title}>{t.listenWhere}</Text>
            {apps.map((app) => (
              <TouchableOpacity key={app.id} style={styles.app} onPress={choose(app.id)} accessibilityRole="button" accessibilityState={{ selected: app.id === current.id }}>
                {app.icon ? <Image source={{ uri: app.icon }} style={styles.icon} /> : (
                  <View style={[styles.icon, styles.noIcon]}><Ionicons name="musical-notes" size={20} color={C.accent} /></View>
                )}
                <Text style={styles.name} numberOfLines={1}>{t[app.name]}</Text>
                {app.id === current.id ? <Text style={styles.now}>{t.listenAppNow}</Text> : null}
              </TouchableOpacity>
            ))}
            <Text style={styles.hint}>{t.listenAppHint}</Text>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignSelf: 'stretch', gap: 8 },
  button: { flex: 1, minHeight: 56, alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 4, borderRadius: 14, backgroundColor: C.cardAlt },
  label: { fontSize: 12, fontWeight: '600', color: C.text },
  back: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' },
  fill: { flex: 1 },
  sheet: { paddingHorizontal: 20, paddingTop: 20, borderTopLeftRadius: 24, borderTopRightRadius: 24, borderWidth: 1, borderBottomWidth: 0, borderColor: C.line, backgroundColor: C.card },
  title: { marginBottom: 6, fontSize: 18, fontWeight: '700', color: C.text },
  app: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 58 },
  icon: { width: 38, height: 38, borderRadius: 10 },
  noIcon: { alignItems: 'center', justifyContent: 'center', backgroundColor: C.selected },
  name: { flex: 1, fontSize: 16, color: C.text },
  now: { fontSize: 13, color: C.accent },
  hint: { marginTop: 8, fontSize: 13, color: C.sub },
});
