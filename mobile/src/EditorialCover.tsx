
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { Text } from './Typography';
import { edits } from './editorial';
import { displayFont, metrics } from './design';
import { useReducedMotion } from './Motion';
import { Button } from './ui';

// Same order as `edits`
const photography = [
  require('../assets/editorial/field.jpg'),
  require('../assets/editorial/off-duty.jpg'),
  require('../assets/editorial/accessories.jpg'),
];

export function EditorialCover({ hasStores, openCollection, exploreBrands }: { hasStores: boolean; openCollection: () => void; exploreBrands: () => void }) {
  const { height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const [index, setIndex] = useState(0);
  const edit = edits[index];

  const fades = useRef(photography.map((_, i) => new Animated.Value(i === 0 ? 1 : 0))).current;
  const zooms = useRef(photography.map(() => new Animated.Value(1))).current;
  const words = useRef(new Animated.Value(1)).current;
  const progress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (reduced) {
      fades.forEach((v, i) => v.setValue(i === index ? 1 : 0));
      zooms.forEach(v => v.setValue(1));
      words.setValue(1);
      progress.setValue(1);
      return;
    }
    zooms[index].setValue(1);
    words.setValue(0);
    progress.setValue(0);

    const visuals = Animated.parallel([
      ...fades.map((v, i) => Animated.timing(v, { toValue: i === index ? 1 : 0, duration: 900, useNativeDriver: true })),
      Animated.timing(zooms[index], { toValue: 1.08, duration: 6000, useNativeDriver: true }),
      Animated.timing(words, { toValue: 1, duration: 700, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]);
    const timer = Animated.timing(progress, { toValue: 1, duration: 5000, easing: Easing.linear, useNativeDriver: false });

    visuals.start();
    timer.start(({ finished }) => { if (finished) setIndex((index + 1) % edits.length); });

    return () => { visuals.stop(); timer.stop(); };
  }, [index, reduced]);

  return (
    <View style={{ height: Math.max(400, height * 0.5), borderRadius: metrics.cardRadius, overflow: 'hidden', backgroundColor: '#000' }}>
      {photography.map((source, i) => (
        <Animated.View key={edits[i].label} style={[StyleSheet.absoluteFill, { opacity: fades[i] }]}>
          {/* Blurred copy fills the empty sides */}
          {i > 0 && <Animated.Image source={source} blurRadius={20} resizeMode="cover" style={{ position: 'absolute', width: '100%', height: '100%' }} />}
          <Animated.Image
            source={source}
            accessibilityLabel={edits[i].alt}
            resizeMode={i === 0 ? 'cover' : 'contain'}
            style={{ width: '100%', height: '100%', transform: [{ scale: i === 0 ? zooms[i] : 1 }] }}
          />
        </Animated.View>
      ))}

      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Svg width="100%" height="100%">
          <Defs>
            <LinearGradient id="coverShade" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor="#000" stopOpacity={0.6} />
              <Stop offset="0.3" stopColor="#000" stopOpacity={0} />
              <Stop offset="0.45" stopColor="#000" stopOpacity={0} />
              <Stop offset="1" stopColor="#000" stopOpacity={0.8} />
            </LinearGradient>
          </Defs>
          <Rect x="0" y="0" width="100%" height="100%" fill="url(#coverShade)" />
        </Svg>
      </View>

      <Pressable accessibilityRole="button" accessibilityLabel="Next theme" style={StyleSheet.absoluteFill} onPress={() => setIndex((index + 1) % edits.length)} />

      <View pointerEvents="box-none" style={{ flex: 1, justifyContent: 'space-between', padding: 22 }}>
        <Text pointerEvents="none" accessibilityRole="header" style={{ fontFamily: displayFont, color: '#fff', fontSize: 34, lineHeight: 39, letterSpacing: -0.8 }}>
          Your favourite brands,{'\n'}all in one place.
        </Text>

        <View pointerEvents="box-none" style={{ gap: 12 }}>
          <Animated.View pointerEvents="none" style={{ gap: 4, opacity: words, transform: [{ translateY: words.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }] }}>
            <Text style={{ fontFamily: displayFont, color: '#fff', fontSize: 24, lineHeight: 29 }}>
              {edit.firstLine} {edit.secondLine}
            </Text>
            <Text style={{ color: 'rgba(255,255,255,0.85)', fontSize: 14, lineHeight: 20 }}>{edit.description}</Text>
          </Animated.View>

          <Button label={hasStores ? 'Explore the brands' : 'Choose a demo store'} icon="arrow-up-right" onPress={hasStores ? exploreBrands : openCollection} style={{ alignSelf: 'flex-start' }} />

          <View style={{ flexDirection: 'row', gap: 10 }}>
            {edits.map((item, i) => (
              <Pressable key={item.label} accessibilityRole="button" accessibilityState={{ selected: i === index }} onPress={() => setIndex(i)} style={{ flex: 1, minHeight: 44, justifyContent: 'center', gap: 7 }}>
                <View style={{ height: 2, backgroundColor: 'rgba(255,255,255,0.3)', overflow: 'hidden' }}>
                  {i === index && <Animated.View style={{ height: 2, backgroundColor: '#fff', width: progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }} />}
                </View>
                <Text style={{ color: i === index ? '#fff' : 'rgba(255,255,255,0.65)', fontSize: 12 }}>{item.label}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      </View>
    </View>
  );
}