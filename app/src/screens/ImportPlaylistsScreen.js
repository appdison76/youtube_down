import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator, Alert, AppState, Linking, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import Artwork from '../components/Artwork';
import { showSaveToast } from '../components/SaveToast';
import TapGuide from '../components/TapGuide';
import { Screen, AppHeader, PillButton } from '../components/ui';
import { C } from '../theme';
import { useLanguage } from '../contexts/LanguageContext';
import { translations } from '../locales/translations';
import { askPhoneMusic, refreshLibrary, useLibrary } from '../services/musicLibrary';
import { askPlaylistFolder, findPhonePlaylists, importPlaylists, readPlaylistFiles } from '../services/phonePlaylists';
import { usePlayer } from '../services/player';
import { openSamsungSettings, useSamsungMusic } from '../services/samsungMusic';

/** 다른 음악 앱에서 내보낸 재생목록을 찾아 한 번에 가져온다. 내보내고 돌아오면 다시 찾는다 */
export default function ImportPlaylistsScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const { currentLanguage } = useLanguage();
  const t = translations[currentLanguage] || translations.ko;
  const library = useLibrary();
  const { track } = usePlayer();
  const hasSamsungMusic = useSamsungMusic();
  const [phone, setPhone] = useState(null); // null = 아직 찾는 중
  const [files, setFiles] = useState([]); // 직접 고른 것
  const [changed, setChanged] = useState({}); // 사람이 직접 바꾼 선택. 번호 → 골랐는지
  const [saving, setSaving] = useState(false);
  const [exported, setExported] = useState(false); // 삼성뮤직에 다녀왔는지

  useEffect(() => {
    refreshLibrary();
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') refreshLibrary(); });
    return () => sub.remove();
  }, []);

  // 돌아올 때마다 노래 목록을 새로 읽으므로, 그것이 끝날 때마다 재생목록도 다시 찾는다
  useEffect(() => {
    if (!library.ready || !library.permission) return undefined;
    let gone = false;
    findPhonePlaylists(library, t).catch((error) => {
      console.error('[ImportPlaylists]', error);
      return [];
    }).then((found) => { if (!gone) setPhone(found); });
    return () => { gone = true; };
  }, [library, t]);

  const lists = useMemo(() => [...files, ...(phone || []).filter((p) => !files.some((f) => f.name === p.name))], [files, phone]);
  const isOn = (list) => changed[list.id] ?? !list.have;
  const usable = lists.filter((list) => list.songs.length);
  const chosen = usable.filter(isOn);

  const allow = async () => {
    try {
      if ((await askPhoneMusic()) === 'never_ask_again') Linking.openSettings();
    } catch (error) {
      console.error('[ImportPlaylists] permission', error);
    }
  };

  const loadFolder = async () => {
    try {
      if (!(await askPlaylistFolder())) return;
      const found = await findPhonePlaylists(library, t);
      setPhone(found);
      if (!found.length) Alert.alert(t.notice, t.importNoneYet);
    } catch (error) {
      console.error('[ImportPlaylists] folder', error);
      Alert.alert(t.error, t.importFailed);
    }
  };

  const openSamsung = () => {
    setExported(true);
    openSamsungSettings().catch((error) => {
      console.error('[ImportPlaylists] samsung', error);
      Alert.alert(t.error, t.unknownError);
    });
  };

  const pickFiles = useCallback(async () => {
    try {
      const answer = await DocumentPicker.getDocumentAsync({ type: '*/*', multiple: true, copyToCacheDirectory: true });
      if (answer.canceled) return;
      const found = await readPlaylistFiles(answer.assets, library, t);
      if (found.length) setFiles(found);
      else Alert.alert(t.notice, t.importNoList);
    } catch (error) {
      console.error('[ImportPlaylists] file', error);
      Alert.alert(t.error, t.importFailed);
    }
  }, [library, t]);

  const save = async () => {
    setSaving(true);
    try {
      await importPlaylists(chosen);
      showSaveToast({ title: t.importedMany.replace('{n}', chosen.length), done: true });
      navigation.goBack();
    } catch (error) {
      console.error('[ImportPlaylists] save', error);
      setSaving(false);
      Alert.alert(t.error, t.importFailed);
    }
  };

  const step = (n, text) => (
    <View style={styles.step}>
      <Text style={styles.stepNumber}>{n}</Text>
      <Text style={styles.stepText}>{text}</Text>
    </View>
  );

  let body;
  if (library.ready && !library.permission) {
    body = (
      <View style={styles.card}>
        <Text style={styles.cardTitle}>{t.phoneMusicTitle}</Text>
        <Text style={styles.hint}>{t.importNeedPhone}</Text>
        <PillButton small primary icon="phone-portrait-outline" title={t.phoneMusicButton} style={styles.button} onPress={allow} />
      </View>
    );
  } else if (!phone) {
    body = <ActivityIndicator color={C.accent} style={styles.loading} />;
  } else {
    body = (
      <>
        {usable.length ? <Text style={styles.label}>{t.importFound.replace('{n}', usable.length)}</Text> : null}
        {usable.map((list) => {
          const on = isOn(list);
          const count = list.songs.length < list.total ? t.importPart.replace('{all}', list.total).replace('{n}', list.songs.length) : t.songCount.replace('{n}', list.songs.length);
          return (
            <TouchableOpacity key={list.id} style={[styles.row, on && styles.rowOn]} onPress={() => setChanged((old) => ({ ...old, [list.id]: !on }))} activeOpacity={0.7} accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
              <Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={25} color={on ? C.accent : C.sub} />
              <Artwork uri={list.songs[0].art} zoom={list.songs[0].artZoom} size={50} />
              <View style={styles.text}>
                <Text style={styles.name} numberOfLines={1}>{list.name}</Text>
                <Text style={styles.count}>{[count, list.have && t.importHave].filter(Boolean).join(' · ')}</Text>
              </View>
            </TouchableOpacity>
          );
        })}
        {lists.filter((list) => !list.songs.length).map((list) => (
          <View key={list.id} style={styles.row}>
            <Ionicons name="alert-circle-outline" size={25} color={C.sub} />
            <View style={styles.text}>
              <Text style={[styles.name, styles.off]} numberOfLines={1}>{list.name}</Text>
              <Text style={styles.count}>{list.total ? t.importNoFiles : t.importEmpty}</Text>
            </View>
          </View>
        ))}
        {usable.some((l) => l.songs.length < l.total) ? <Text style={styles.label}>{t.importMissing}</Text> : null}

        {hasSamsungMusic ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>{t.importSamsungTitle}</Text>
            <Text style={[styles.hint, styles.why]}>{t.importWhy}</Text>
            {step(1, t.importDo0)}
            <View style={styles.inStep}>
              <PillButton small primary={!usable.length && !exported} icon="open-outline" title={t.openSamsungMusic} onPress={openSamsung} />
              <Text style={styles.hint}>{t.importPath}</Text>
            </View>
            {step(2, t.importDo1)}
            <TapGuide above={2} tap={t.importStep1} />
            {step(3, t.importDo2)}
            <TapGuide pills={t.importStep2.split(' → ')} />
            <View style={styles.inStep}>
              <Text style={styles.hint}>{t.importFolder}</Text>
              <Text style={styles.folder}>Download › SamsungMusic › Playlists</Text>
            </View>
            {step(4, t.importDo3)}
            <TapGuide above={1} tap={t.importStep3} below={1} />
            {step(5, t.importDo4)}
            <View style={styles.inStep}>
              <Text style={styles.hint}>{t.importBack}</Text>
              <PillButton small primary={!usable.length && exported} icon="folder-open-outline" title={t.importLoad} style={styles.button} onPress={loadFolder} />
              <Text style={[styles.hint, styles.after]}>{t.importAgain}</Text>
            </View>
          </View>
        ) : null}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>{t.importOtherTitle}</Text>
          <Text style={styles.hint}>{t.importOtherHint}</Text>
          <Text style={styles.app}>{t.importPoweramp}</Text>
          <Text style={styles.hint}>{t.importPowerampHow}</Text>
          <Text style={styles.app}>{t.importEtc}</Text>
          <Text style={styles.hint}>{t.importEtcHow}</Text>
          <Text style={styles.app}>{t.importStream}</Text>
          <Text style={styles.hint}>{t.importStreamWhy}</Text>
          <PillButton small icon="document-outline" title={t.importPickFile} style={styles.button} onPress={pickFiles} />
        </View>
      </>
    );
  }

  return (
    <Screen>
      <AppHeader title={t.importScreen} onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={styles.body}>{body}</ScrollView>
      {usable.length && library.permission ? (
        <View style={[styles.bottom, { paddingBottom: 12 + (track ? 0 : insets.bottom) }]}>
          <PillButton primary title={t.importMany.replace('{n}', chosen.length)} disabled={saving || !chosen.length} onPress={save} />
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { paddingTop: 6, paddingBottom: 30 },
  loading: { marginTop: 80 },
  label: { paddingHorizontal: 20, paddingVertical: 10, fontSize: 14, color: C.sub },
  row: { flexDirection: 'row', alignItems: 'center', gap: 13, minHeight: 68, paddingHorizontal: 20 },
  rowOn: { backgroundColor: 'rgba(122,53,232,0.18)' },
  text: { flex: 1 },
  name: { fontSize: 16, fontWeight: '700', color: C.text },
  count: { marginTop: 3, fontSize: 13, color: C.sub },
  card: { marginHorizontal: 20, marginTop: 12, padding: 18, borderWidth: 1, borderColor: C.line, borderRadius: 18, backgroundColor: C.card },
  cardTitle: { marginBottom: 8, fontSize: 17, fontWeight: '700', color: C.text },
  step: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 36 },
  stepNumber: { width: 24, height: 24, lineHeight: 24, borderRadius: 12, overflow: 'hidden', textAlign: 'center', fontSize: 13, fontWeight: '700', color: '#fff', backgroundColor: C.fill },
  stepText: { flex: 1, fontSize: 16, color: C.text },
  hint: { marginTop: 4, fontSize: 14, lineHeight: 20, color: C.sub },
  app: { marginTop: 14, fontSize: 15, fontWeight: '700', color: C.text },
  button: { marginTop: 14 },
  why: { marginTop: 0, marginBottom: 12 },
  inStep: { marginLeft: 34, marginBottom: 14 },
  folder: { marginTop: 6, fontSize: 14, fontWeight: '700', color: C.text },
  off: { color: C.sub },
  after: { marginTop: 14 },
  bottom: { paddingHorizontal: 20, paddingTop: 12, borderTopWidth: 1, borderTopColor: C.line, backgroundColor: C.bar },
});
