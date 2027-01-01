import { useCallback, useMemo, useRef, useState } from 'react';
import { BackHandler } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';

/**
 * 목록에서 여러 개 고르기. list = 지금 보이는 것, field = 번호가 든 칸.
 * items = 고른 것을 보이는 순서대로. 뒤로 가기를 누르거나 다른 화면으로 가면 끝난다.
 */
export const usePick = (list, field = 'id') => {
  const [ids, setIds] = useState(null); // null = 고르는 중이 아님
  const on = ids !== null;
  const start = useCallback((item) => setIds(new Set([item[field]])), [field]);
  const stop = useCallback(() => setIds(null), []);
  const toggle = useCallback((item) => setIds((old) => {
    const next = new Set(old);
    if (!next.delete(item[field])) next.add(item[field]);
    return next;
  }), [field]);
  const items = useMemo(() => (ids ? list.filter((x) => ids.has(x[field])) : []), [ids, list, field]);
  const all = on && list.length > 0 && items.length === list.length;
  const toggleAll = () => setIds(new Set(all ? [] : list.map((x) => x[field])));

  const picking = useRef(on);
  picking.current = on;
  useFocusEffect(useCallback(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!picking.current) return false;
      stop();
      return true;
    });
    return () => {
      sub.remove();
      stop();
    };
  }, [stop]));

  return { on, items, all, start, stop, toggle, toggleAll, has: (item) => on && ids.has(item[field]) };
};
