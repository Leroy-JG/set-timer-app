import { memo, useEffect, useRef, useState } from 'react';
import { Animated, AppState, Easing, Platform, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import type { ToneColors } from '../brand';
import { useTheme } from './theme';

const NATIVE = Platform.OS !== 'web';

/** Vague : `count` périodes de largeur `period`, creux/crête de `2 × amp`, fermée vers le bas jusqu'à `height`. */
function wavePath(period: number, amp: number, count: number, height: number) {
  let d = `M0 ${amp} Q ${period / 4} ${-amp} ${period / 2} ${amp}`;
  for (let i = 1; i < count * 2; i++) d += ` T ${(period / 2) * (i + 1)} ${amp}`;
  return `${d} V ${height} H 0 Z`;
}

/**
 * Eau dans le cadran : son niveau est le temps restant (ou le temps passé, pour un chrono qui monte). Deux vagues se croisent à la surface.
 * Tout est animé par le système (pilote natif) : le niveau va d'un seul geste jusqu'à la fin de l'étape, sans redessiner l'écran.
 */
export const Water = memo(function Water({
  d,
  colors,
  running,
  startAt,
  ms,
  rising,
  still,
}: {
  /** Diamètre du disque. */
  d: number;
  colors: ToneColors;
  running: boolean;
  /** Début de l'étape quand le chrono tourne. */
  startAt: number | null;
  /** Durée de l'étape. */
  ms: number;
  rising: boolean;
  /** Niveau (0–1) quand le chrono ne tourne pas. */
  still: number;
}) {
  const theme = useTheme();
  const amp = Math.max(4, d * 0.02);
  const period = d / 2;
  const lift = amp * 0.9; // la vague de derrière dépasse un peu
  const waveH = 2 * amp + lift + 8;
  const empty = d + 2 * amp + lift + 6; // niveau « vide » : les vagues sont entièrement sous le disque

  const level = useRef(new Animated.Value(empty)).current;
  const driftFront = useRef(new Animated.Value(0)).current;
  const driftBack = useRef(new Animated.Value(0)).current;

  // Au retour au premier plan, le niveau est recalé sur l'heure réelle.
  const [sync, setSync] = useState(0);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') setSync((n) => n + 1);
    });
    return () => sub.remove();
  }, []);

  const moving = running && startAt !== null && Number.isFinite(ms);
  const fixed = moving ? -1 : still;
  useEffect(() => {
    level.stopAnimation();
    const at = (fraction: number) => empty * (1 - Math.min(1, Math.max(0, fraction)));
    if (!moving || startAt === null) {
      level.setValue(at(fixed));
      return;
    }
    const left = Math.max(0, startAt + ms - Date.now());
    level.setValue(at(rising ? 1 - left / ms : left / ms));
    const anim = Animated.timing(level, { toValue: at(rising ? 1 : 0), duration: left, easing: Easing.linear, useNativeDriver: NATIVE });
    anim.start();
    return () => anim.stop();
  }, [level, moving, startAt, ms, rising, empty, fixed, sync]);

  useEffect(() => {
    if (!moving) return;
    const loop = (value: Animated.Value, duration: number) =>
      Animated.loop(Animated.timing(value, { toValue: 1, duration, easing: Easing.linear, useNativeDriver: NATIVE }));
    const anims = [loop(driftFront, 3800), loop(driftBack, 5600)];
    anims.forEach((a) => a.start());
    return () => anims.forEach((a) => a.stop());
  }, [moving, driftFront, driftBack]);

  const wave = (top: number, color: string, height: number, drift: Animated.Value, from: number, to: number) => (
    <Animated.View style={{ position: 'absolute', left: -period, top, transform: [{ translateX: drift.interpolate({ inputRange: [0, 1], outputRange: [from, to] }) }] }}>
      <Svg width={period * 4} height={waveH}>
        <Path d={wavePath(period, height, 4, waveH)} fill={color} />
      </Svg>
    </Animated.View>
  );

  return (
    <View pointerEvents="none" style={{ position: 'absolute', width: d, height: d, borderRadius: d / 2, overflow: 'hidden', backgroundColor: theme.key }}>
      <Animated.View style={{ position: 'absolute', left: 0, top: 0, width: d, height: d, transform: [{ translateY: level }] }}>
        {wave(-(2 * amp + lift), colors.waterBack, amp * 1.15, driftBack, -period, 0)}
        {wave(-2 * amp, colors.water, amp, driftFront, 0, -period)}
        <View style={{ position: 'absolute', left: 0, top: 0, width: d, height: empty, backgroundColor: colors.water }} />
      </Animated.View>
    </View>
  );
});
