import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

/** 다른 앱에서 어디를 누르는지 보여주는 작은 그림. tap = 누를 줄, above/below = 그 위아래에 있는 다른 줄 수, pills = 차례로 누를 단추들 */
export default function TapGuide({ tap, pills, above = 0, below = 0 }) {
  const other = (n, key) => Array.from({ length: n }, (_, i) => (
    <View key={`${key}${i}`} style={styles.row}><View style={[styles.bar, { width: `${i % 2 ? 34 : 48}%` }]} /></View>
  ));
  return (
    <View style={styles.screen} importantForAccessibility="no-hide-descendants">
      {pills ? (
        <View style={styles.pills}>
          {pills.map((name, i) => (
            <React.Fragment key={name}>
              {i ? <Ionicons name="chevron-forward" size={15} color="#8b8b93" /> : null}
              <View style={[styles.pill, styles.tap]}><Text style={styles.pillText}>{name}</Text></View>
            </React.Fragment>
          ))}
        </View>
      ) : (
        <>
          {other(above, 'a')}
          <View style={[styles.row, styles.tap]}>
            <Text style={styles.text} numberOfLines={2}>{tap}</Text>
            <Ionicons name="hand-left" size={20} color={MARK} style={styles.hand} />
          </View>
          {other(below, 'b')}
        </>
      )}
    </View>
  );
}

const MARK = '#FF8A5B';
const styles = StyleSheet.create({
  screen: { marginLeft: 34, marginTop: 4, marginBottom: 12, padding: 8, borderRadius: 14, backgroundColor: '#000' },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 34, paddingHorizontal: 12 },
  bar: { height: 8, borderRadius: 4, backgroundColor: '#2e2e33' },
  tap: { borderWidth: 2, borderColor: MARK, borderRadius: 12, backgroundColor: '#1b1b1e' },
  text: { flex: 1, paddingVertical: 9, fontSize: 15, fontWeight: '600', color: '#fff' },
  hand: { transform: [{ rotate: '90deg' }] },
  pills: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 5 },
  pill: { paddingHorizontal: 10, paddingVertical: 8 },
  pillText: { fontSize: 14, fontWeight: '600', color: '#fff' },
});
