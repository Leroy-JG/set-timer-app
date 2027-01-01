import { useEffect } from 'react';
import { BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { modeOf, MODES, type ModeId } from '../domain/modes';
import { planOf, type Store } from '../domain/store';
import { currentSegment, elapsedMs, formatElapsed, formatTime, remainingMs } from '../domain/timer';
import { Icon } from './icons';
import { FONT, useTheme } from './theme';
import { useClock } from './useClock';

export const HEADER = 48;

/** Temps affiché par un chrono qui tourne sur un autre écran. */
function LiveTime({ store, id, color }: { store: Store; id: ModeId; color: string }) {
  const run = store.runs[id];
  const plan = planOf(store, id);
  const now = useClock(run);
  const rising = plan.countUp && currentSegment(plan, run).kind !== 'prep';
  return (
    <Text style={{ color, fontFamily: FONT.digits, fontSize: 20, fontVariant: ['tabular-nums'] }}>
      {rising ? formatElapsed(elapsedMs(plan, run, now)) : formatTime(remainingMs(plan, run, now))}
    </Text>
  );
}

/** En haut : le nom de l'écran (ouvre le menu) et, s'il y en a un, le chrono qui tourne ailleurs. */
export function Header({ store, running, open, onToggle, onSelect }: { store: Store; running: ModeId | null; open: boolean; onToggle: () => void; onSelect: (id: ModeId) => void }) {
  const theme = useTheme();
  const elsewhere = running && running !== store.mode ? running : null;
  return (
    <View style={styles.header}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${modeOf(store.mode).name}, choisir un autre chrono`}
        aria-expanded={open}
        onPress={onToggle}
        style={({ pressed }) => [styles.title, { opacity: pressed ? 0.6 : 1 }]}
      >
        <Text numberOfLines={1} style={{ color: theme.text, fontFamily: FONT.bold, fontSize: 22 }}>
          {modeOf(store.mode).name}
        </Text>
        <View style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}>
          <Icon name="chevron" color={theme.text} size={22} />
        </View>
      </Pressable>
      {elsewhere && !open ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Revenir à ${modeOf(elsewhere).name}, en cours`}
          onPress={() => onSelect(elsewhere)}
          style={({ pressed }) => [styles.elsewhere, { backgroundColor: theme.key, opacity: pressed ? 0.6 : 1 }]}
        >
          <Text numberOfLines={1} style={{ color: theme.text, fontFamily: FONT.semibold, fontSize: 14 }}>
            {modeOf(elsewhere).name}
          </Text>
          <LiveTime store={store} id={elsewhere} color={theme.text} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** Menu déroulant : tous les chronos. Se ferme en touchant à côté ou avec le bouton retour d'Android. */
export function Menu({ store, running, top, onSelect, onClose }: { store: Store; running: ModeId | null; top: number; onSelect: (id: ModeId) => void; onClose: () => void }) {
  const theme = useTheme();
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [onClose]);

  return (
    <View style={[StyleSheet.absoluteFill, { top }]}>
      <Pressable accessibilityLabel="Fermer le menu" onPress={onClose} style={[StyleSheet.absoluteFill, { backgroundColor: theme.bg, opacity: 0.85 }]} />
      <ScrollView role="menu" style={{ flexGrow: 0, backgroundColor: theme.key }} contentContainerStyle={{ paddingVertical: 6 }}>
        {MODES.map((mode) => {
          const current = mode.id === store.mode;
          return (
            <Pressable
              key={mode.id}
              role="menuitem"
              accessibilityLabel={mode.name}
              aria-current={current ? 'page' : undefined}
              onPress={() => onSelect(mode.id)}
              style={({ pressed }) => [styles.item, { backgroundColor: pressed ? theme.track : 'transparent' }]}
            >
              <View style={{ flex: 1 }}>
                <Text style={{ color: current ? theme.action : theme.text, fontFamily: FONT.bold, fontSize: 17, lineHeight: 22 }}>{mode.name}</Text>
                <Text style={{ color: theme.muted, fontFamily: FONT.semibold, fontSize: 13, lineHeight: 17 }}>{mode.hint}</Text>
              </View>
              {running === mode.id ? <LiveTime store={store} id={mode.id} color={theme.text} /> : current ? <Icon name="check" color={theme.action} /> : null}
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { height: HEADER, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', alignSelf: 'stretch', gap: 12 },
  title: { height: HEADER, flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  elsewhere: { height: 36, borderRadius: 8, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 8 },
  item: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingVertical: 7 },
});
