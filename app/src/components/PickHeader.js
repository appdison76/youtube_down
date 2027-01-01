import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { IconButton } from './ui';
import { C } from '../theme';

/** 여러 개를 고르는 동안 위쪽 줄 대신 나온다. 높이는 AppHeader 와 같다. pick = usePick() */
export default function PickHeader({ pick, t }) {
  return (
    <SafeAreaView edges={['top']} style={styles.back}>
      <View style={styles.header}>
        <IconButton icon="close" label={t.cancel} onPress={pick.stop} />
        <Text style={styles.title} numberOfLines={1}>{t.pickedCount.replace('{n}', pick.items.length)}</Text>
        <TouchableOpacity style={styles.all} onPress={pick.toggleAll} accessibilityRole="button">
          <Text style={styles.allText}>{pick.all ? t.pickNone : t.pickAll}</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

/** 고른 것으로 할 일. actions = [{ icon, label, main, color, onPress }] */
export function PickBar({ actions, disabled, style }) {
  return (
    <View style={[styles.bar, style]}>
      {actions.map((a) => {
        const color = disabled ? C.line : a.color || (a.main ? C.accent : C.text);
        return (
          <TouchableOpacity key={a.icon} style={styles.action} onPress={a.onPress} disabled={disabled} accessibilityRole="button" accessibilityState={{ disabled: !!disabled }}>
            <Ionicons name={a.icon} size={23} color={color} />
            <Text style={[styles.label, { color }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{a.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  back: { backgroundColor: C.selected },
  header: { flexDirection: 'row', alignItems: 'center', height: 56, paddingLeft: 8, paddingRight: 8 },
  title: { flex: 1, marginLeft: 6, fontSize: 19, fontWeight: '700', color: C.text },
  all: { height: 44, justifyContent: 'center', paddingHorizontal: 12 },
  allText: { fontSize: 15, fontWeight: '700', color: C.accent },
  bar: { flexDirection: 'row', borderTopWidth: 1, borderTopColor: C.line, backgroundColor: C.cardAlt },
  action: { flex: 1, minHeight: 62, alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 6 },
  label: { fontSize: 13, fontWeight: '600' },
});
