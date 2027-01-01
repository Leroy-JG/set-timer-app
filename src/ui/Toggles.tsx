import { memo } from 'react';
import { Pressable, Text, View } from 'react-native';
import type { Prefs } from '../domain/prefs';
import { Icon, type IconName } from './icons';
import { FONT, useTheme } from './theme';

const ITEMS: { key: keyof Prefs; icon: IconName; caption: string; label: string }[] = [
  { key: 'sound', icon: 'sound', caption: 'Son', label: 'Son, même téléphone en silencieux' },
  { key: 'notifications', icon: 'bell', caption: 'Notifs', label: 'Notifications : temps restant et fin' },
  { key: 'awake', icon: 'sun', caption: 'Écran', label: 'Écran toujours allumé' },
];

/** Son, notifications, écran allumé : barré et estompé quand c'est coupé. */
export const Toggles = memo(function Toggles({ prefs, onToggle }: { prefs: Prefs; onToggle: (key: keyof Prefs, on: boolean) => void }) {
  const theme = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignSelf: 'stretch' }}>
      {ITEMS.map(({ key, icon, caption, label }) => {
        const on = prefs[key];
        const color = on ? theme.text : theme.muted;
        return (
          <Pressable
            key={key}
            accessibilityRole="switch"
            accessibilityLabel={label}
            aria-checked={on}
            onPress={() => onToggle(key, !on)}
            style={({ pressed }) => ({
              flex: 1,
              height: 44,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 7,
              opacity: pressed ? 0.6 : 1,
            })}
          >
            <Icon name={icon} color={color} size={20} off={!on} behind={theme.bg} />
            <Text style={{ color, fontFamily: FONT.semibold, fontSize: 14, textDecorationLine: on ? 'none' : 'line-through' }}>{caption}</Text>
          </Pressable>
        );
      })}
    </View>
  );
});
