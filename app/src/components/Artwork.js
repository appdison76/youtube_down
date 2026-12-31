import React, { useEffect, useState } from 'react';
import { View, Image } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { C } from '../theme';

/** 정사각형 노래 그림. 그림이 없거나 못 불러오면 음표를 보여 준다. zoom = 유튜브 그림의 검은 띠를 잘라 내는 정도 */
export default function Artwork({ uri, zoom = 1, size, radius = 10, style }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [uri]);
  return (
    <View style={[{ width: size, height: size, borderRadius: radius, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: C.selected }, style]}>
      <Ionicons name="musical-notes" size={size * 0.4} color={C.accent} />
      {uri && !failed ? (
        <Image
          source={{ uri }}
          resizeMode="cover"
          onError={() => setFailed(true)}
          style={{ position: 'absolute', width: size, height: size, transform: [{ scale: zoom }] }}
        />
      ) : null}
    </View>
  );
}
