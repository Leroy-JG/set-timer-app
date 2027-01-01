import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Mode } from '../domain/modes';
import { completedSteps, stepProgress, type Plan, type Run } from '../domain/timer';
import { FONT, useTheme } from './theme';
import { useClock } from './useClock';

const HEIGHT = 48;
const MIN_BAR = 8;
const MAX_BAR = 26;

export const barsHeight = (mode: Mode, plan: Plan) => (!mode.stepName ? 0 : plan.blocks > 1 ? 2 * HEIGHT : HEIGHT);

/** Numéros affichés : tous s'il y a la place, sinon un sur cinq ou un sur dix. */
const numbered = (n: number, total: number) => n === 1 || total <= 12 || n % (total <= 40 ? 5 : 10) === 0;

function Row({
  name,
  total,
  done,
  progress,
  current,
  heights,
  onPress,
}: {
  name: string;
  total: number;
  done: number;
  /** Part faite de la barre en cours. */
  progress: number;
  /** Barre où on en est, -1 si tout est fini. */
  current: number;
  heights?: number[];
  onPress: (i: number) => void;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.row, { gap: total > 40 ? 1 : total > 20 ? 2 : 4 }]}>
      {Array.from({ length: total }, (_, i) => (
        <Pressable
          key={i}
          accessibilityRole="button"
          accessibilityLabel={`Aller à : ${name.toLowerCase()} ${i + 1}`}
          aria-selected={i === current}
          onPress={() => onPress(i)}
          style={({ pressed }) => [styles.cell, { opacity: pressed ? 0.5 : 1 }]}
        >
          <View style={[styles.bar, { height: heights?.[i] ?? MIN_BAR, backgroundColor: theme.track }]}>
            <View style={{ width: `${(i < done ? 1 : i === done ? progress : 0) * 100}%`, height: '100%', backgroundColor: theme.done }} />
          </View>
          <View style={styles.numberBox}>
            {numbered(i + 1, total) ? (
              <Text numberOfLines={1} style={[styles.number, { color: i === current ? theme.text : theme.muted }]}>
                {i + 1}
              </Text>
            ) : null}
          </View>
        </Pressable>
      ))}
    </View>
  );
}

/**
 * Une barre par série (ou tour), blanche quand elle est faite, qui se remplit pendant qu'elle tourne. Appuyer dessus y va directement : chrono
 * remis à zéro, en attente du « GO ». Avec plusieurs blocs, une première rangée montre les blocs et la seconde les tours du bloc en cours.
 * Quand les efforts n'ont pas tous la même durée (pyramide), la hauteur des barres la montre.
 */
export const Bars = memo(function Bars({ mode, plan, run, onJump }: { mode: Mode; plan: Plan; run: Run; onJump: (step: number) => void }) {
  const now = useClock(run);
  if (!mode.stepName) return null;
  const { rounds, blocks } = plan;
  const finished = run.phase === 'done';
  const done = completedSteps(plan, run);
  const block = Math.min(blocks - 1, Math.floor(done / rounds));
  const inBlock = done - block * rounds;
  const progress = stepProgress(plan, run, now);

  const works = plan.segments.filter((s) => s.kind === 'work').map((s) => s.ms);
  const longest = Math.max(...works);
  const uneven = works.some((ms) => ms !== longest);
  const heights = uneven ? works.map((ms) => Math.round(MIN_BAR + (MAX_BAR - MIN_BAR) * (ms / longest))) : undefined;

  return (
    <View style={{ alignSelf: 'stretch' }}>
      {blocks > 1 ? (
        <Row
          name={mode.blockName ?? 'bloc'}
          total={blocks}
          done={finished ? blocks : block}
          progress={(inBlock + progress) / rounds}
          current={finished ? -1 : block}
          onPress={(i) => onJump(i * rounds)}
        />
      ) : null}
      <Row
        name={mode.stepName}
        total={rounds}
        done={inBlock}
        progress={progress}
        current={finished ? -1 : inBlock}
        heights={heights}
        onPress={(i) => onJump(block * rounds + i)}
      />
    </View>
  );
});

const styles = StyleSheet.create({
  row: { flexDirection: 'row', height: HEIGHT },
  // toute la hauteur est touchable, pas seulement la barre
  cell: { flex: 1, flexBasis: 0, minWidth: 0, justifyContent: 'flex-end' },
  bar: { borderRadius: 2, overflow: 'hidden' },
  // plus large que la barre quand il y en a beaucoup : le numéro déborde des deux côtés au lieu d'être coupé
  numberBox: { height: 18, width: 28, alignSelf: 'center' },
  number: { textAlign: 'center', fontFamily: FONT.digits, fontSize: 14, lineHeight: 18 },
});
