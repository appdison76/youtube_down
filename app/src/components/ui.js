import React from 'react';
import { View, Text, Image, TouchableOpacity, StatusBar, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import LanguageSelector from './LanguageSelector';
import HeaderTitle from './HeaderTitle';
import { C, BG_GRADIENT, BUTTON_GRADIENT, RING_GRADIENT } from '../theme';

/** 화면 바탕: 위쪽이 은은한 보라색 */
export function Screen({ children }) {
  return (
    <View style={styles.screen}>
      <StatusBar barStyle="light-content" />
      <LinearGradient colors={BG_GRADIENT} locations={[0, 0.45, 1]} style={StyleSheet.absoluteFill} />
      {children}
    </View>
  );
}

/** 위쪽 줄. onBack 을 주면 로고 대신 뒤로 가기가 나온다. children = 오른쪽 버튼 */
export function AppHeader({ title, onLogoPress, onBack, children }) {
  return (
    <SafeAreaView edges={['top']}>
      <View style={styles.header}>
        {onBack ? (
          <IconButton icon="chevron-back" onPress={onBack} style={styles.back} />
        ) : (
          <TouchableOpacity style={styles.logo} onPress={onLogoPress} activeOpacity={0.7}>
            <Image source={require('../../assets/icon.png')} style={styles.logoImage} />
          </TouchableOpacity>
        )}
        <HeaderTitle title={title} />
        {children}
        <LanguageSelector />
      </View>
    </SafeAreaView>
  );
}

export function IconButton({ icon, onPress, size = 24, color = C.text, style, label }) {
  return (
    <TouchableOpacity
      style={[styles.iconButton, style]}
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Ionicons name={icon} size={size} color={color} />
    </TouchableOpacity>
  );
}

/** 둥근 버튼. primary = 보라-파랑 그라데이션, 아니면 어두운 테두리 버튼 */
export function PillButton({ title, icon, iconColor, onPress, primary = false, small = false, disabled, style, children }) {
  const height = small ? 46 : 52;
  const inner = (
    <>
      {children}
      {icon ? <Ionicons name={icon} size={small ? 17 : 19} color={iconColor || '#fff'} /> : null}
      {title ? (
        <Text style={[styles.pillText, small && styles.pillTextSmall]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
          {title}
        </Text>
      ) : null}
    </>
  );
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.8}
      accessibilityRole="button"
      style={[{ height, borderRadius: height / 2, overflow: 'hidden' }, disabled && styles.disabled, style]}
    >
      {primary ? (
        <LinearGradient colors={BUTTON_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0.3 }} style={styles.pill}>
          {inner}
        </LinearGradient>
      ) : (
        <View style={[styles.pill, styles.pillDark, { borderRadius: height / 2 }]}>{inner}</View>
      )}
    </TouchableOpacity>
  );
}

/** 빛나는 보라색 원 */
export function GlowRing({ size, border = 5, children }) {
  const inner = size - border * 2;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      {[1.24, 1.16, 1.08].map((k) => (
        <View
          key={k}
          pointerEvents="none"
          style={[styles.glow, { width: size * k, height: size * k, borderRadius: size }]}
        />
      ))}
      <LinearGradient
        colors={RING_GRADIENT}
        start={{ x: 0.85, y: 0.05 }}
        end={{ x: 0.2, y: 0.95 }}
        style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center' }}
      >
        <LinearGradient
          colors={['#2B1B60', '#150F2C', '#120E26']}
          style={{ width: inner, height: inner, borderRadius: inner / 2, alignItems: 'center', justifyContent: 'center' }}
        >
          {children}
        </LinearGradient>
      </LinearGradient>
    </View>
  );
}

const BARS = [34, 58, 96, 70, 108, 46, 62, 28];

/** 원 양옆의 소리 막대 */
export function SoundBars({ flip = false }) {
  const bars = flip ? BARS : [...BARS].reverse();
  return (
    <View style={[styles.bars, !flip && styles.barsLeft]} pointerEvents="none">
      {bars.map((h, i) => {
        const near = flip ? 1 - i / BARS.length : (i + 1) / BARS.length;
        return <View key={i} style={[styles.bar, { height: h, opacity: 0.12 + near * 0.55 }]} />;
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  header: { flexDirection: 'row', alignItems: 'center', height: 56, paddingLeft: 20, paddingRight: 10 },
  logo: { width: 34, height: 34, borderRadius: 8, overflow: 'hidden', marginRight: 10 },
  logoImage: { width: 34, height: 34 },
  back: { marginLeft: -14, marginRight: 2 },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  pill: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 12 },
  pillDark: { backgroundColor: C.card, borderWidth: 1, borderColor: C.line },
  pillText: { color: '#fff', fontSize: 16, fontWeight: '700', flexShrink: 1 },
  pillTextSmall: { fontSize: 14 },
  disabled: { opacity: 0.5 },
  glow: { position: 'absolute', backgroundColor: 'rgba(122,60,255,0.10)' },
  bars: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 5, overflow: 'hidden' },
  barsLeft: { justifyContent: 'flex-end' },
  bar: { width: 3, borderRadius: 2, backgroundColor: '#6C6BFF' },
});
