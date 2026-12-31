import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import BottomSheet from './BottomSheet';
import { IconButton, PillButton } from './ui';
import { C } from '../theme';
import { setSleep, useSleepLeft } from '../services/player';

const MINUTES = [15, 30, 45];

/** 남은 시간을 짧게. 켜져 있지 않으면 null */
export const sleepText = (left, t) => {
  if (left === null) return null;
  return left === 0 ? t.sleepAtSongEndShort : t.minutesLeft.replace('{n}', Math.ceil(left / 60_000));
};

/** 잠들 때 끄기 */
export default function SleepSheet({ visible, onClose, t }) {
  const left = useSleepLeft();
  const [own, setOwn] = useState(null); // 직접 정하는 분. null = 고르는 화면
  useEffect(() => { if (visible) setOwn(null); }, [visible]);

  const start = (minutes) => {
    setSleep(minutes);
    onClose();
  };
  const change = (by) => setOwn((m) => Math.min(480, Math.max(5, m + by)));
  const row = (label, onPress, { icon, color } = {}) => (
    <TouchableOpacity key={label} style={styles.row} onPress={onPress} accessibilityRole="button">
      <Text style={[styles.text, color && { color }]}>{label}</Text>
      {icon ? <Ionicons name={icon} size={19} color={color || C.sub} /> : null}
    </TouchableOpacity>
  );

  return (
    <BottomSheet visible={visible} onClose={onClose} closeLabel={t.close}>
      <View style={styles.head}>
        <Text style={styles.title}>{t.sleepTimer}</Text>
        {left === null ? null : <Text style={styles.left}>{sleepText(left, t)}</Text>}
      </View>
      {own === null ? (
        <>
          {left === null ? null : row(t.sleepOff, () => start(null), { icon: 'close', color: C.danger })}
          {MINUTES.map((m) => row(t.minutes.replace('{n}', m), () => start(m)))}
          {row(t.oneHour, () => start(60))}
          {row(t.sleepAtSongEnd, () => start(0))}
          {row(t.sleepOwn, () => setOwn(90), { icon: 'chevron-forward' })}
        </>
      ) : (
        <>
          <View style={styles.own}>
            <IconButton icon="remove-circle-outline" size={40} style={styles.step} label="-5" onPress={() => change(-5)} />
            <Text style={styles.minutes}>{t.minutes.replace('{n}', own)}</Text>
            <IconButton icon="add-circle-outline" size={40} style={styles.step} label="+5" onPress={() => change(5)} />
          </View>
          <PillButton primary title={t.sleepStart} style={styles.button} onPress={() => start(own)} />
        </>
      )}
      <Text style={styles.hint}>{t.sleepHint}</Text>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 22, paddingBottom: 8 },
  title: { flex: 1, fontSize: 18, fontWeight: '700', color: C.text },
  left: { fontSize: 14, fontWeight: '700', color: C.accent },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 50, paddingHorizontal: 22 },
  text: { flex: 1, fontSize: 16, color: C.text },
  own: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 14, paddingVertical: 24 },
  step: { width: 60, height: 60 },
  minutes: { minWidth: 120, textAlign: 'center', fontSize: 28, fontWeight: '800', color: C.text },
  button: { marginHorizontal: 22 },
  hint: { paddingHorizontal: 22, paddingTop: 10, paddingBottom: 4, fontSize: 13, color: C.sub },
});
