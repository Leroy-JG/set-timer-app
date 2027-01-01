import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import { PanResponder, Platform, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import type { ToneColors } from '../brand';
import { angleFraction, unwrapFraction } from '../domain/timer';
import { useTheme } from './theme';
import { Water } from './Water';

/** Chronomètre libre : pas de fin connue, l'anneau fait un tour par minute. */
const FREE_LAP_MS = 60_000;

/**
 * Le cadran : un anneau et de l'eau, qui montrent le temps restant (ils se vident vers 00:00, dans le sens des aiguilles d'une montre) ou le
 * temps passé si `rising`. Avec `onSeek`, on peut appuyer ou glisser sur l'anneau pendant le décompte pour déplacer l'horloge : le point
 * touché devient le point de départ de l'arc (un quart du cercle = un quart du temps écoulé). Le centre (`children`) reçoit ses propres appuis.
 */
export function Ring({
  size,
  colors,
  running,
  startAt,
  elapsedMs,
  ms,
  rising,
  full,
  onSeek,
  children,
}: {
  size: number;
  colors: ToneColors;
  running: boolean;
  startAt: number | null;
  /** Temps passé sur l'étape quand le chrono ne tourne pas. */
  elapsedMs: number;
  ms: number;
  rising: boolean;
  /** Tout est fini : anneau plein. */
  full: boolean;
  onSeek?: (elapsed: number) => void;
  children?: React.ReactNode;
}) {
  const theme = useTheme();
  const free = !Number.isFinite(ms);
  const span = free ? FREE_LAP_MS : ms;

  // Pendant le décompte ce composant se redessine seul : environ un demi-degré par image, pas plus.
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!running) return;
    const id = setInterval(redraw, Math.min(250, Math.max(33, Math.round(span / 720))));
    return () => clearInterval(id);
  }, [running, span]);

  const elapsed = Math.max(0, running && startAt !== null ? Date.now() - startAt : elapsedMs);
  const past = Math.min(1, free ? (elapsed % span) / span : elapsed / span);

  const stroke = Math.round(size * 0.045);
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const arc = c * (full ? 1 : rising ? past : 1 - past);
  const startDeg = full || rising ? 0 : past * 360; // angle du point de départ de l'arc, depuis le haut
  const rad = past * 2 * Math.PI;
  const knob = { x: size / 2 + r * Math.sin(rad), y: size / 2 - r * Math.cos(rad) };
  const interactive = running && !!onSeek;
  const pad = stroke; // le curseur dépasse un peu de l'anneau

  // Geste : appui ou glissement. Les valeurs « vivantes » passent par des refs (le PanResponder n'est créé qu'une fois).
  const box = useRef<View>(null);
  const live = useRef({ interactive, onSeek, size });
  live.current = { interactive, onSeek, size };
  const center = useRef<{ x: number; y: number } | null>(null);
  const active = useRef(false);
  const moved = useRef(false);
  const start = useRef({ x: 0, y: 0 });
  const last = useRef(0);

  const refreshCenter = useCallback((then?: (old: { x: number; y: number } | null, fresh: { x: number; y: number }) => void) => {
    box.current?.measureInWindow((x, y, w, h) => {
      if (w <= 0 || h <= 0) return;
      const fresh = { x: x + w / 2, y: y + h / 2 };
      const old = center.current;
      center.current = fresh;
      then?.(old, fresh);
    });
  }, []);

  const apply = useCallback((pageX: number, pageY: number, first: boolean) => {
    const origin = center.current;
    if (!origin || !active.current) return;
    const dx = pageX - origin.x;
    const dy = pageY - origin.y;
    if (first && Math.hypot(dx, dy) > live.current.size * 0.56) {
      active.current = false; // touche hors du cercle
      return;
    }
    const raw = angleFraction(dx, dy);
    const next = first ? raw : unwrapFraction(last.current, raw);
    last.current = next;
    live.current.onSeek?.(next);
  }, []);

  // La position du cercle est mesurée à l'avance : un appui très bref (le doigt repart avant la fin d'une mesure) compte quand même.
  useEffect(() => {
    if (interactive) refreshCenter();
  }, [interactive, size, refreshCenter]);

  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => live.current.interactive,
        onMoveShouldSetPanResponder: () => false,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e) => {
          const { pageX, pageY } = e.nativeEvent;
          start.current = { x: pageX, y: pageY };
          active.current = true;
          moved.current = false;
          if (center.current) apply(pageX, pageY, true);
          // Vérifie la position (l'écran a pu bouger depuis la dernière mesure) ; si elle a changé, on recalcule le point touché.
          refreshCenter((old, fresh) => {
            if (old && Math.hypot(old.x - fresh.x, old.y - fresh.y) < 2) return;
            if (moved.current) return;
            active.current = true;
            apply(start.current.x, start.current.y, true);
          });
        },
        onPanResponderMove: (_e, g) => {
          moved.current = true;
          apply(g.moveX, g.moveY, false);
        },
        onPanResponderRelease: () => {
          active.current = false;
        },
        onPanResponderTerminate: () => {
          active.current = false;
        },
      }),
    [apply, refreshCenter],
  );

  return (
    <View
      ref={box}
      onLayout={() => refreshCenter()}
      {...pan.panHandlers}
      accessibilityHint={interactive ? 'Touchez le cercle pour avancer ou reculer le chrono' : undefined}
      style={[
        { width: size, height: size, alignItems: 'center', justifyContent: 'center' },
        Platform.OS === 'web' ? ({ touchAction: 'none', userSelect: 'none', cursor: interactive ? 'pointer' : 'default' } as object) : null,
      ]}
    >
      <View pointerEvents="none" style={{ position: 'absolute', alignItems: 'center', justifyContent: 'center', width: size, height: size }}>
        <Water
          d={Math.round(size - 2 * stroke - 12)}
          colors={colors}
          running={running}
          startAt={startAt}
          ms={ms}
          rising={rising}
          still={full ? 1 : free ? 0 : rising ? past : 1 - past}
        />
      </View>
      <View pointerEvents="none" style={{ position: 'absolute', left: -pad, top: -pad }}>
        <Svg width={size + 2 * pad} height={size + 2 * pad} viewBox={`${-pad} ${-pad} ${size + 2 * pad} ${size + 2 * pad}`}>
          <Circle cx={size / 2} cy={size / 2} r={r} stroke={theme.track} strokeWidth={stroke} fill="none" />
          {arc > 0.5 ? (
            <Circle
              cx={size / 2}
              cy={size / 2}
              r={r}
              stroke={colors.bar}
              strokeWidth={stroke}
              fill="none"
              strokeDasharray={`${arc} ${c}`}
              transform={`rotate(${-90 + startDeg} ${size / 2} ${size / 2})`}
            />
          ) : null}
          {interactive ? <Circle cx={knob.x} cy={knob.y} r={stroke * 0.85} fill={theme.done} stroke={theme.bg} strokeWidth={4} /> : null}
        </Svg>
      </View>
      {children}
    </View>
  );
}
