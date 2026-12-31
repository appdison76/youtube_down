import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, FlatList, TouchableOpacity, Animated, PanResponder, Alert, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import BottomSheet from './BottomSheet';
import NameSheet from './NameSheet';
import { showSaveToast } from './SaveToast';
import SongRow from './SongRow';
import { C } from '../theme';
import { findSong, saveAsPlaylist } from '../services/musicLibrary';
import { getQueue, jumpTo, moveInQueue, removeFromQueue, usePlayer } from '../services/player';

const ROW = 66;
const GRIP = 60; // 오른쪽 손잡이 너비
const EDGE = 50; // 목록 끝에 이만큼 가까이 끌면 저절로 밀린다
const REMOVE_AT = 110; // 왼쪽으로 이만큼 밀면 뺀다

const clamp = (n, max) => Math.min(max, Math.max(0, n));

/** 다음에 나올 노래들. 누르면 그 노래로 넘어가고, 손잡이를 끌면 순서가 바뀌고, 왼쪽으로 밀면 빠진다 */
export default function QueueSheet({ visible, onClose, t }) {
  const { index, count, shuffle } = usePlayer();
  const [songs, setSongs] = useState([]);
  const [naming, setNaming] = useState(false);
  const [drag, setDrag] = useState(null); // { mode: 'move' | 'swipe', from, to }
  useEffect(() => {
    if (visible) getQueue().then(setSongs, () => {});
  }, [visible, index, count, shuffle]);

  const at = Math.max(0, songs.findIndex((s) => s.index === index));
  const current = songs[at];
  const next = songs.slice(at + 1);

  const apply = useCallback((work) => work.then(setSongs).catch((error) => {
    console.error('[QueueSheet]', error);
    getQueue().then(setSongs, () => {});
  }), []);
  const move = (from, to) => {
    if (from === to || to < 0 || to >= next.length) return;
    const list = [...next];
    list.splice(to, 0, ...list.splice(from, 1));
    setSongs([...songs.slice(0, at + 1), ...list]); // 답을 기다리는 동안 제자리로 튀지 않게
    apply(moveInQueue(at + 1 + from, at + 1 + to));
  };
  const remove = (i) => {
    setSongs(songs.filter((s) => s !== next[i]));
    apply(removeFromQueue(next[i].index));
  };

  // 손짓은 목록 전체에서 한 번에 받는다. 줄마다 받으면 화면 밖으로 밀린 줄이 사라지면서 끊긴다
  const live = useRef({}).current;
  Object.assign(live, { next, move, remove });
  const box = useRef(null);
  const list = useRef(null);
  const g = useRef({ top: 0, left: 0, width: 0, height: 0, scroll: 0, y: 0, timer: null, drag: null }).current;
  const top = useRef(new Animated.Value(0)).current;
  const slide = useRef(new Animated.Value(0)).current;

  const measure = () => box.current?.measureInWindow((x, y, width, height) => Object.assign(g, { left: x, top: y, width, height }));
  const begin = (value) => {
    g.drag = value;
    setDrag(value);
  };
  const place = () => {
    top.setValue(g.y - g.top - ROW / 2);
    const to = clamp(Math.floor((g.y - g.top + g.scroll) / ROW), live.next.length - 1);
    if (g.drag && to !== g.drag.to) begin({ ...g.drag, to });
  };
  const autoScroll = () => {
    const over = g.y - g.top < EDGE ? -1 : g.y - g.top > g.height - EDGE ? 1 : 0;
    const scroll = clamp(g.scroll + over * 12, Math.max(0, live.next.length * ROW - g.height));
    if (scroll === g.scroll) return;
    g.scroll = scroll;
    list.current?.scrollToOffset({ offset: scroll, animated: false });
    place();
  };
  const finish = (done) => {
    clearInterval(g.timer);
    const d = g.drag;
    begin(null);
    if (done && d) done(d);
  };

  const responder = useRef(PanResponder.create({
    onStartShouldSetPanResponderCapture: (e) => {
      const { pageX, pageY } = e.nativeEvent;
      return pageX > g.left + g.width - GRIP && Math.floor((pageY - g.top + g.scroll) / ROW) < live.next.length;
    },
    onMoveShouldSetPanResponderCapture: (_, s) => s.dx < -14 && Math.abs(s.dx) > Math.abs(s.dy) * 2,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (_, s) => {
      const grip = s.x0 > g.left + g.width - GRIP;
      const from = Math.floor((s.y0 - g.top + g.scroll) / ROW);
      if (from < 0 || from >= live.next.length) return;
      if (grip) {
        g.y = s.y0;
        slide.setValue(0);
        g.timer = setInterval(autoScroll, 16);
        begin({ mode: 'move', from, to: from });
        place();
      } else {
        top.setValue(from * ROW - g.scroll);
        slide.setValue(Math.min(0, s.dx));
        begin({ mode: 'swipe', from, to: from });
      }
    },
    onPanResponderMove: (_, s) => {
      if (g.drag?.mode === 'move') {
        g.y = s.moveY || g.y;
        place();
      } else if (g.drag) {
        slide.setValue(Math.min(0, s.dx));
      }
    },
    onPanResponderRelease: (_, s) => finish((d) => {
      if (d.mode === 'move') live.move(d.from, d.to);
      else if (s.dx < -REMOVE_AT) live.remove(d.from);
    }),
    onPanResponderTerminate: () => finish(),
  })).current;
  useEffect(() => () => clearInterval(g.timer), [g]);

  const row = (item, props) => (
    <SongRow song={{ ...item, artZoom: findSong(item.id)?.artZoom, artist: item.artist || '' }} t={t} onPress={() => jumpTo(item.index)} {...props} />
  );
  const grip = (i) => (
    <View
      style={styles.grip}
      accessible
      accessibilityLabel={`${next[i].title} ${t.moveSong}`}
      accessibilityActions={[{ name: 'up', label: t.moveUp }, { name: 'down', label: t.moveDown }, { name: 'remove', label: t.removeFromQueue }]}
      onAccessibilityAction={({ nativeEvent: { actionName } }) => (actionName === 'remove' ? remove(i) : move(i, i + (actionName === 'up' ? -1 : 1)))}
    >
      <Ionicons name="reorder-three-outline" size={26} color={drag?.mode === 'move' && drag.from === i ? C.accent : C.sub} />
    </View>
  );
  /** 끄는 동안 다른 줄이 비켜 주는 거리 */
  const shift = (i) => {
    if (drag?.mode !== 'move') return 0;
    if (i > drag.from && i <= drag.to) return -ROW;
    if (i < drag.from && i >= drag.to) return ROW;
    return 0;
  };

  const save = async (name) => {
    try {
      await saveAsPlaylist(name, [...new Set(songs.map((s) => s.id))]);
      showSaveToast({ title: t.playlistSaved, message: name, done: true });
    } catch (error) {
      console.error('[QueueSheet] save', error);
      Alert.alert(t.error, t.playlistGroupCreateError);
    }
  };

  return (
    <>
      <BottomSheet visible={visible} onClose={onClose} closeLabel={t.close}>
        <View style={styles.head}>
          <Text style={styles.title}>{t.upNext}</Text>
          <TouchableOpacity style={styles.save} onPress={() => { onClose(); setNaming(true); }} accessibilityRole="button">
            <Text style={styles.saveText}>{t.saveQueue}</Text>
          </TouchableOpacity>
        </View>
        {current ? <Text style={styles.label}>{t.nowPlayingSong}</Text> : null}
        {current ? row(current, { playing: true, onPress: onClose }) : null}
        {next.length ? <Text style={styles.label}>{t.upNextSongs}<Text style={styles.hint}>{`  ·  ${t.upNextHint}`}</Text></Text> : <Text style={styles.empty}>{t.upNextEmpty}</Text>}
        <View ref={box} style={styles.box} onLayout={measure} onTouchStart={measure} {...responder.panHandlers}>
          <FlatList
            ref={list}
            data={next}
            extraData={drag}
            keyExtractor={(s) => `${s.index}-${s.id}`}
            getItemLayout={(_, i) => ({ length: ROW, offset: ROW * i, index: i })}
            onScroll={(e) => { if (!g.timer || !g.drag) g.scroll = e.nativeEvent.contentOffset.y; }}
            scrollEventThrottle={16}
            scrollEnabled={!drag}
            renderItem={({ item, index: i }) => (
              <View style={[styles.row, { transform: [{ translateY: shift(i) }] }, drag?.from === i && styles.hidden]}>
                <View style={styles.main}>{row(item)}</View>
                {grip(i)}
              </View>
            )}
          />
          {drag && next[drag.from] ? (
            <Animated.View style={[styles.float, { top }]} pointerEvents="none">
              {drag.mode === 'swipe' ? <View style={styles.removing}><Text style={styles.removeText}>{t.removeFromQueue}</Text></View> : null}
              <Animated.View style={[styles.row, styles.lifted, drag.mode === 'move' && styles.moving, { transform: [{ translateX: slide }] }]}>
                <View style={styles.main}>{row(next[drag.from])}</View>
                {grip(drag.from)}
              </Animated.View>
            </Animated.View>
          ) : null}
        </View>
      </BottomSheet>
      <NameSheet visible={naming} title={t.saveQueue} placeholder={t.newPlaylistName} t={t} onSave={save} onClose={() => setNaming(false)} />
    </>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', paddingLeft: 20, paddingRight: 8, paddingBottom: 4 },
  title: { flex: 1, fontSize: 18, fontWeight: '700', color: C.text },
  save: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12 },
  saveText: { fontSize: 14, fontWeight: '700', color: C.accent },
  label: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 6, fontSize: 13, color: C.sub },
  hint: { fontSize: 12 },
  empty: { padding: 30, textAlign: 'center', fontSize: 14, color: C.sub },
  box: { flexShrink: 1, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', height: ROW },
  main: { flex: 1 },
  grip: { width: GRIP - 6, height: ROW, alignItems: 'center', justifyContent: 'center' },
  hidden: { opacity: 0 },
  float: { position: 'absolute', left: 0, right: 0, height: ROW },
  lifted: { backgroundColor: C.card },
  moving: { backgroundColor: C.selected, borderRadius: 16, elevation: 8 },
  removing: { ...StyleSheet.absoluteFillObject, alignItems: 'flex-end', justifyContent: 'center', paddingRight: 28, backgroundColor: '#8E2B3A' },
  removeText: { fontSize: 15, fontWeight: '700', color: '#fff' },
});
