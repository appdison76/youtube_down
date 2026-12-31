import React, { useEffect, useRef, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, PanResponder, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import Artwork from '../components/Artwork';
import { Screen, IconButton } from '../components/ui';
import { C } from '../theme';
import { useLanguage } from '../contexts/LanguageContext';
import { translations } from '../locales/translations';
import { findSong } from '../services/musicLibrary';
import { togglePlay, usePlayer } from '../services/player';
import { OWN_MAX, setTone, useTone } from '../services/tone';

const HEIGHT = 240;
const KNOB = 28;
const RANGE = HEIGHT - KNOB; // 동그라미가 움직이는 길이
const BANDS = ['toneLowest', 'toneLow', 'toneMiddle', 'toneHigh', 'toneHighest'];

const clamp = (n) => Math.min(OWN_MAX, Math.max(-OWN_MAX, n));

/** 위아래로 끄는 막대. 막대 어디를 눌러도 그 자리로 간다 */
function Slider({ value, label, onChange }) {
  const start = useRef(0);
  const change = useRef(onChange);
  change.current = onChange;
  const responder = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onStartShouldSetPanResponderCapture: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e) => {
      start.current = e.nativeEvent.locationY;
      to(start.current);
    },
    onPanResponderMove: (_, g) => to(start.current + g.dy),
  })).current;
  function to(y) {
    change.current(clamp(Math.round(OWN_MAX - ((y - KNOB / 2) / RANGE) * OWN_MAX * 2)));
  }
  const top = ((OWN_MAX - value) / (OWN_MAX * 2)) * RANGE;
  const middle = HEIGHT / 2;
  const center = top + KNOB / 2;
  return (
    <View style={styles.band}>
      <Text style={[styles.value, value !== 0 && { color: C.accent }]}>{value > 0 ? `+${value}` : value}</Text>
      <View
        style={styles.touch}
        {...responder.panHandlers}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={label.replace('\n', ' ')}
        accessibilityValue={{ min: -OWN_MAX, max: OWN_MAX, now: value }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => onChange(clamp(value + (e.nativeEvent.actionName === 'increment' ? 1 : -1)))}
      >
        <View pointerEvents="none" style={styles.line} />
        <View pointerEvents="none" style={[styles.line, styles.filled, { top: Math.min(center, middle), height: Math.abs(center - middle) }]} />
        <View pointerEvents="none" style={[styles.knob, { top }]} />
      </View>
      <Text style={styles.label} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>{label}</Text>
    </View>
  );
}

/** 음색을 직접 맞추는 화면 */
export default function ToneScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const { currentLanguage } = useLanguage();
  const t = translations[currentLanguage] || translations.ko;
  const { own } = useTone();
  const { track, isPlaying } = usePlayer();
  const [values, setValues] = useState(own);
  const latest = useRef(values);
  useEffect(() => { setTone('own'); }, []);

  const change = (band, value) => {
    if (latest.current[band] === value) return;
    latest.current = latest.current.map((v, i) => (i === band ? value : v));
    setValues(latest.current);
    setTone('own', latest.current);
  };
  const reset = () => {
    latest.current = [0, 0, 0, 0, 0];
    setValues(latest.current);
    setTone('own', latest.current);
  };

  return (
    <Screen>
      <View style={[styles.header, { marginTop: insets.top }]}>
        <IconButton icon="chevron-back" size={26} label={t.close} onPress={() => navigation.goBack()} />
        <Text style={styles.title} numberOfLines={1}>{t.toneOwn}</Text>
        <TouchableOpacity onPress={reset} style={styles.reset} accessibilityRole="button"><Text style={styles.resetText}>{t.toneReset}</Text></TouchableOpacity>
      </View>
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 20 }}>
        {track ? (
          <View style={styles.song}>
            <Artwork uri={track.art} zoom={findSong(track.id)?.artZoom} size={52} />
            <View style={styles.songText}>
              <Text style={styles.songTitle} numberOfLines={1}>{track.title}</Text>
              <Text style={styles.songHint} numberOfLines={1}>{t.toneListen}</Text>
            </View>
            <TouchableOpacity style={styles.play} onPress={togglePlay} accessibilityRole="button" accessibilityLabel={isPlaying ? t.pause : t.play}>
              <Ionicons name={isPlaying ? 'pause' : 'play'} size={22} color="#fff" style={isPlaying ? null : { marginLeft: 3 }} />
            </TouchableOpacity>
          </View>
        ) : null}
        <View style={styles.card}>
          {BANDS.map((key, i) => <Slider key={key} label={t[key]} value={values[i]} onChange={(v) => change(i, v)} />)}
        </View>
        <Text style={styles.hint}>{t.toneOwnGuide}</Text>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', height: 56, paddingLeft: 6, paddingRight: 10 },
  title: { flex: 1, fontSize: 20, fontWeight: '700', color: C.text },
  reset: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12 },
  resetText: { fontSize: 15, fontWeight: '600', color: C.accent },
  song: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingVertical: 10 },
  songText: { flex: 1 },
  songTitle: { fontSize: 16, fontWeight: '700', color: C.text },
  songHint: { marginTop: 3, fontSize: 13, color: C.sub },
  play: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: C.fill },
  card: { flexDirection: 'row', margin: 20, paddingVertical: 20, paddingHorizontal: 6, borderWidth: 1, borderColor: C.line, borderRadius: 18, backgroundColor: C.card },
  band: { flex: 1, alignItems: 'center' },
  value: { fontSize: 15, fontWeight: '700', color: C.sub, fontVariant: ['tabular-nums'] },
  touch: { width: '100%', height: HEIGHT, marginVertical: 12, alignItems: 'center' },
  line: { position: 'absolute', top: 0, width: 6, height: HEIGHT, borderRadius: 3, backgroundColor: C.line },
  filled: { borderRadius: 0, backgroundColor: C.accent },
  knob: { position: 'absolute', width: KNOB, height: KNOB, borderRadius: KNOB / 2, backgroundColor: '#fff' },
  label: { height: 36, fontSize: 13, lineHeight: 18, textAlign: 'center', color: C.text },
  hint: { paddingHorizontal: 30, textAlign: 'center', fontSize: 14, lineHeight: 22, color: C.sub },
});
