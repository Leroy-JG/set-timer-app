import { useCallback, useMemo, useState } from 'react';
import { Keyboard, Platform, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { modeOf, visibleFields, type ModeId } from '../src/domain/modes';
import { planOf } from '../src/domain/store';
import { requestBackgroundUnrestricted, useBackgroundRestricted } from '../src/liveTimer';
import { openNotificationSettings, useNotificationStatus } from '../src/notifications';
import { Bars, barsHeight } from '../src/ui/Bars';
import { Counter } from '../src/ui/Counter';
import { Dial } from '../src/ui/Dial';
import { Fields, fieldsHeight } from '../src/ui/Fields';
import { Laps } from '../src/ui/Laps';
import { Header, HEADER, Menu } from '../src/ui/Menu';
import { FONT, useTheme } from '../src/ui/theme';
import { Toggles } from '../src/ui/Toggles';
import { useTimers } from '../src/ui/useTimers';

const GAP = 14;
const TOP = 4;
const BOTTOM = 12;
const CONTROLS = 44; // hauteur des rangées « Son / Notifs / Écran » et « Compteur »

function Notice({ text, error, onPress }: { text: string; error?: boolean; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable accessibilityRole="link" onPress={onPress} style={{ alignSelf: 'stretch', paddingVertical: 4 }}>
      <Text style={{ color: error ? theme.error : theme.muted, fontFamily: FONT.semibold, fontSize: 13, lineHeight: 18, textDecorationLine: 'underline', textAlign: 'center' }}>{text}</Text>
    </Pressable>
  );
}

/** L'écran : le même pour tous les chronos, avec les réglages et les barres de celui choisi dans le menu. */
export default function TimerScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const t = useTimers();
  const { store, running, prefs } = t;
  const [menu, setMenu] = useState(false);
  const closeMenu = useCallback(() => setMenu(false), []);
  const toggleMenu = useCallback(() => {
    Keyboard.dismiss();
    setMenu((open) => !open);
  }, []);
  const { show } = t;
  const select = useCallback(
    (id: ModeId) => {
      show(id);
      setMenu(false);
    },
    [show],
  );

  const notifications = useNotificationStatus();
  // Android : l'économie de batterie peut couper l'app en arrière-plan ; on propose (une fois par lancement) de l'autoriser à rester active.
  const backgroundRestricted = useBackgroundRestricted();
  const [backgroundAsked, setBackgroundAsked] = useState(false);
  const askBackground = useCallback(() => {
    setBackgroundAsked(true);
    requestBackgroundUnrestricted();
  }, []);

  const mode = modeOf(store.mode);
  const config = store.configs[mode.id];
  const fields = useMemo(() => visibleFields(mode, config), [mode, config]);

  if (!t.ready) return <View style={{ flex: 1, backgroundColor: theme.bg }} />;

  const plan = planOf(store, mode.id);
  const run = store.runs[mode.id];

  // Le cadran prend toute la place que les autres laissent, pour que l'écran tienne sans défiler.
  const column = Math.min(width, 520) - 40;
  const others = HEADER + fieldsHeight(fields.length) + 2 * CONTROLS + barsHeight(mode, plan) + GAP * (3 + (fields.length ? 1 : 0) + (mode.stepName ? 1 : 0));
  const size = Math.round(Math.max(220, Math.min(column, 400, height - insets.top - insets.bottom - TOP - BOTTOM - others)));

  const native = Platform.OS !== 'web';
  const silenced = native && prefs.notifications && notifications === 'denied';
  const sleepy = native && (prefs.notifications || prefs.sound) && backgroundRestricted && !backgroundAsked;

  return (
    <View style={{ flex: 1, backgroundColor: theme.bg }}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          flexGrow: 1,
          alignItems: 'center',
          gap: GAP,
          paddingHorizontal: 20,
          paddingTop: insets.top + TOP,
          paddingBottom: insets.bottom + BOTTOM,
          maxWidth: 520,
          width: '100%',
          alignSelf: 'center',
        }}
        keyboardShouldPersistTaps="handled"
      >
        <Header store={store} running={running} open={menu} onToggle={toggleMenu} onSelect={select} />
        {fields.length ? <Fields key={mode.id} fields={fields} config={config} onSet={t.set} onNudge={t.nudge} /> : null}
        <View style={{ flexGrow: 1, justifyContent: 'center' }}>
          <Dial mode={mode} plan={plan} run={run} size={size} onPress={t.press} onSeek={t.seekTo} onReset={t.reset} onLap={t.lap} />
        </View>
        <Toggles prefs={prefs} onToggle={t.setPref} />
        {silenced ? (
          <Notice error text="Notifications refusées par le téléphone. Ouvrir les réglages" onPress={openNotificationSettings} />
        ) : sleepy ? (
          <Notice text="Laisser le chrono tourner hors de l’app" onPress={askBackground} />
        ) : null}
        <Counter value={store.counts[mode.id]} onAdd={t.addCount} onReset={t.resetCount} />
        {mode.stepName ? <Bars mode={mode} plan={plan} run={run} onJump={t.jump} /> : null}
        {mode.id === 'chrono' && store.laps.length ? <Laps laps={store.laps} /> : null}
      </ScrollView>
      {menu ? <Menu store={store} running={running} top={insets.top + TOP + HEADER} onSelect={select} onClose={closeMenu} /> : null}
    </View>
  );
}
