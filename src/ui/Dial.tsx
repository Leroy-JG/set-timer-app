import { memo } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import type { Tone } from '../brand';
import { kindLabel, stepLabel } from '../domain/messages';
import type { Mode } from '../domain/modes';
import { currentSegment, elapsedMs, formatElapsed, formatTime, remainingMs, totalMs, type Plan, type Run } from '../domain/timer';
import { Key } from './Key';
import { Ring } from './Ring';
import { FONT, useTheme } from './theme';
import { useClock } from './useClock';

function toneOf(mode: Mode, plan: Plan, run: Run): Tone {
  if (run.phase === 'done') return 'done';
  // La couleur dit ce qui se passe : rien à dire à l'arrêt, ni quand le chrono ne sait pas si c'est un effort ou un repos.
  if (run.phase === 'idle' || plan.manual || mode.id === 'chrono') return 'base';
  return currentSegment(plan, run).kind;
}

/** Ce qui est écrit dans le cadran : au-dessus du temps, le temps (ou « GO »), et en dessous. */
function texts(mode: Mode, plan: Plan, run: Run, now: number): { above: string; main: string; below: string } {
  const segment = currentSegment(plan, run);
  const step = stepLabel(mode, plan, segment.step);
  const total = totalMs(plan);
  if (run.phase === 'done') return { above: '', main: 'GO', below: 'Terminé' };
  if (run.phase === 'idle') {
    const length = Number.isFinite(total) ? formatTime(total) : '';
    return { above: '', main: 'GO', below: plan.manual || run.index > 0 ? step : mode.stepName ? `${length} au total` : length };
  }
  const rising = plan.countUp && !run.prep;
  return {
    above: run.phase === 'paused' ? 'En pause' : kindLabel(mode, plan, run.index, run.prep),
    main: rising ? formatElapsed(elapsedMs(plan, run, now)) : formatTime(remainingMs(plan, run, now)),
    below: step || (plan.countUp && Number.isFinite(segment.ms) ? `Limite ${formatTime(segment.ms)}` : ''),
  };
}

/** Cadran : un appui au centre lance, puis termine la série (Séries) ou met en pause (les autres chronos). */
export const Dial = memo(function Dial({
  mode,
  plan,
  run,
  size,
  onPress,
  onSeek,
  onReset,
  onLap,
}: {
  mode: Mode;
  plan: Plan;
  run: Run;
  size: number;
  onPress: () => void;
  onSeek: (elapsed: number) => void;
  onReset: () => void;
  onLap: () => void;
}) {
  const theme = useTheme();
  const now = useClock(run);
  const segment = currentSegment(plan, run);
  const running = run.phase === 'running';
  const rising = plan.countUp && segment.kind !== 'prep';
  const { above, main, below } = texts(mode, plan, run, now);
  const go = main === 'GO';
  const label = running ? (plan.manual ? 'Terminer la série' : 'Mettre en pause') : run.phase === 'paused' ? 'Reprendre' : 'Go, lancer le chrono';
  // Petit cadran : ses coins ne suffisent plus, les boutons s'écartent un peu pour ne pas toucher l'anneau.
  const aside = -Math.max(0, (CORNER - size * 0.17) * 1.6);
  const started = run.phase === 'paused' || (run.phase === 'idle' && run.index > 0);

  return (
    <View style={{ width: size, height: size }}>
      <Ring
        size={size}
        colors={theme.tones[toneOf(mode, plan, run)]}
        running={running}
        startAt={run.startAt}
        elapsedMs={run.elapsedMs}
        ms={segment.ms}
        rising={rising}
        full={run.phase === 'done'}
        onSeek={plan.manual ? onSeek : undefined}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          onPress={onPress}
          style={({ pressed }) => [styles.center, { width: size * 0.78, height: size * 0.78, borderRadius: size, opacity: pressed ? 0.6 : 1 }]}
        >
          <Text numberOfLines={1} style={[styles.line, { color: theme.text, fontSize: size * 0.062, lineHeight: size * 0.085 }]}>
            {above}
          </Text>
          <Text
            accessibilityRole={go ? undefined : 'timer'}
            numberOfLines={1}
            style={[
              styles.main,
              {
                color: theme.text,
                fontSize: size * (main.length > 5 ? 0.24 : 0.32),
                lineHeight: size * 0.34,
                opacity: run.phase === 'paused' ? 0.6 : 1,
              },
            ]}
          >
            {main}
          </Text>
          <Text numberOfLines={1} style={[styles.line, { color: theme.text, fontSize: size * (below.length > 30 ? 0.042 : 0.05), lineHeight: size * 0.085 }]}>
            {below}
          </Text>
        </Pressable>
      </Ring>
      {/* Dans les coins laissés libres par le cercle, et seulement quand ils servent. */}
      {mode.id === 'chrono' && running ? <Key icon="lap" label="Noter un tour" onPress={onLap} style={[styles.corner, { left: aside }]} /> : null}
      {!plan.manual && started ? <Key icon="reset" label="Recommencer depuis le début" onPress={onReset} style={[styles.corner, { right: aside }]} /> : null}
    </View>
  );
});

const CORNER = 48;

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  line: { fontFamily: FONT.semibold, textAlign: 'center' },
  main: {
    fontFamily: FONT.digits,
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
    ...(Platform.OS === 'web' ? ({ whiteSpace: 'nowrap' } as object) : { includeFontPadding: false }),
  },
  corner: { position: 'absolute', bottom: 0, width: CORNER, height: CORNER, borderRadius: CORNER / 2 },
});
